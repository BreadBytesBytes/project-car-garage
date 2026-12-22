import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// Local-only integration check; requires the project's Supabase database container.
const args = [
  'exec',
  '-i',
  'supabase_db_project-car-garage',
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-v',
  'ON_ERROR_STOP=1',
  '-At',
];
const [owner, vehicle, task, planA, planB, requestA, requestB] = Array.from(
  { length: 7 },
  () => randomUUID(),
);
const email = `${owner}@example.invalid`;
const [maintenanceRule, maintenanceInstance, maintenanceRequest] = Array.from(
  { length: 3 },
  () => randomUUID(),
);
const auth = `set local role authenticated; set local request.jwt.claim.sub='${owner}';`;

function query(sql) {
  const result = spawnSync('docker', args, {
    input: sql,
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}

function session(sql, onOutput = () => {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args);
    let output = '';
    let error = '';
    child.on('error', reject);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      onOutput(output);
    });
    child.stderr.on('data', (chunk) => {
      error += chunk;
    });
    child.on('close', (code) => resolve({ code, output, error }));
    child.stdin.end(sql);
  });
}

query(`begin;
  insert into auth.users(id,email) values('${owner}','${email}');
  insert into public.vehicles(id,garage_id,year,make,model,configuration_state,current_mileage,mileage_unit)
    select '${vehicle}',id,2013,'Scion','FR-S','stock',80000,'mi' from public.garages where owner_id='${owner}';
  insert into public.tasks(id,vehicle_id,title) values('${task}','${vehicle}','Shared completion Task');
  insert into public.work_plans(id,vehicle_id,title,status) values
    ('${planA}','${vehicle}','Session A','in_progress'),('${planB}','${vehicle}','Session B','in_progress');
  insert into public.work_plan_tasks(work_plan_id,task_id,sequence) values('${planA}','${task}',1),('${planB}','${task}',1);
  insert into public.maintenance_rules(id,vehicle_id,title,kind,origin,source_label,source_version,source_schedule,schedule)
    values('${maintenanceRule}','${vehicle}','Concurrent routine','service','user_custom','Test','1','{"mode":"manual"}','{"mode":"manual"}');
  insert into public.maintenance_instances(id,rule_id) values('${maintenanceInstance}','${maintenanceRule}');
  commit;`);
let readyTimer;
try {
  let signal;
  const ready = new Promise((resolve) => {
    signal = resolve;
  });
  const first = session(
    `begin; ${auth}
    select public.complete_work_plan('${planA}','${requestA}',array['${task}'::uuid]);
    select 'completion-held'; select pg_sleep(2); commit;`,
    (output) => {
      if (output.includes('completion-held')) signal();
    },
  );
  await Promise.race([
    ready,
    first.then(() => {
      throw new Error('First session exited before holding completion.');
    }),
    new Promise((_, reject) => {
      readyTimer = setTimeout(
        () => reject(new Error('Completion lock not observed.')),
        10000,
      );
    }),
  ]);
  clearTimeout(readyTimer);
  const second = session(`begin; set local statement_timeout='10s'; ${auth}
    select public.complete_work_plan('${planB}','${requestB}',array['${task}'::uuid]); commit;`);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.code, 0, a.error);
  assert.notEqual(
    b.code,
    0,
    'A competing Work Plan must not complete the same Task twice.',
  );
  assert.match(b.error, /Completed Tasks must be open Tasks/);
  assert.equal(
    Number(
      query(
        `select count(*) from public.work_record_tasks where task_id='${task}';`,
      ),
    ),
    1,
  );
  assert.equal(
    query(`select status from public.work_plans where id='${planB}';`),
    'in_progress',
  );
  let maintenanceSignal;
  const maintenanceReady = new Promise((resolve) => {
    maintenanceSignal = resolve;
  });
  const maintenanceFirst = session(
    `begin; ${auth}
    select public.complete_maintenance('${maintenanceInstance}','${maintenanceRequest}',80000,'mi');
    select 'maintenance-held'; select pg_sleep(2); commit;`,
    (output) => {
      if (output.includes('maintenance-held')) maintenanceSignal();
    },
  );
  await Promise.race([
    maintenanceReady,
    maintenanceFirst.then(() => {
      throw new Error('Maintenance session exited before holding completion.');
    }),
    new Promise((_, reject) => {
      readyTimer = setTimeout(
        () => reject(new Error('Maintenance lock not observed.')),
        10000,
      );
    }),
  ]);
  clearTimeout(readyTimer);
  const maintenanceSecond =
    session(`begin; set local statement_timeout='10s'; ${auth}
    select public.complete_maintenance('${maintenanceInstance}','${randomUUID()}',80000,'mi'); commit;`);
  const [completed, competing] = await Promise.all([
    maintenanceFirst,
    maintenanceSecond,
  ]);
  assert.equal(completed.code, 0, completed.error);
  assert.notEqual(
    competing.code,
    0,
    'Competing requests cannot complete the same maintenance instance twice.',
  );
  assert.match(competing.error, /Maintenance was already completed/);
  const repeated = await session(`begin; ${auth}
    select public.complete_maintenance('${maintenanceInstance}','${maintenanceRequest}',80000,'mi'); commit;`);
  assert.equal(repeated.code, 0, repeated.error);
  assert.equal(
    Number(
      query(
        `select count(*) from public.maintenance_instances where rule_id='${maintenanceRule}' and status='completed';`,
      ),
    ),
    1,
  );
  assert.equal(
    Number(
      query(
        `select count(*) from public.maintenance_instances where rule_id='${maintenanceRule}' and status='pending';`,
      ),
    ),
    1,
  );
  assert.equal(
    Number(
      query(
        `select count(*) from public.work_records where completion_request_id='${maintenanceRequest}';`,
      ),
    ),
    1,
  );
} finally {
  clearTimeout(readyTimer);
  query(`begin; set local request.jwt.claim.sub='${owner}';
    select public.delete_vehicle('${vehicle}','DELETE');
    delete from auth.users where id='${owner}' and email='${email}'; commit;`);
}
assert.equal(
  Number(
    query(
      `select count(*) from public.work_plan_tasks where task_id='${task}';`,
    ),
  ),
  0,
);
console.log(
  'PASS: competing Work Plan and maintenance completions rejected; maintenance retry returned one Work Record and one next instance; controlled fixture deletion succeeded.',
);
