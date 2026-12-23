import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// The local project container only. Never addresses a linked database.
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
function query(sql) {
  const result = spawnSync('docker', args, {
    input: sql,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}
function session(sql) {
  const child = spawn('docker', args, { windowsHide: true });
  let output = '',
    error = '';
  const waiters = [];
  child.stdout.on('data', (chunk) => {
    output += chunk;
    for (const waiter of waiters)
      if (output.includes(waiter.text)) waiter.resolve();
  });
  child.stderr.on('data', (chunk) => {
    error += chunk;
  });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output, error }));
  });
  child.stdin.write(sql + '\n');
  return {
    child,
    done,
    until(text) {
      if (output.includes(text)) return Promise.resolve();
      return Promise.race([
        new Promise((resolve) => waiters.push({ text, resolve })),
        done.then(() => {
          throw Error('Session ended before ' + text);
        }),
        new Promise((_, reject) => {
          const timer = setTimeout(
            () => reject(Error('Timeout waiting for ' + text)),
            10000,
          );
          timer.unref();
        }),
      ]);
    },
  };
}
const owner = randomUUID(),
  first = randomUUID(),
  second = randomUUID();
const original = query('select row_to_json(p) from private.ai_policy p;');
const escaped = original.replaceAll("'", "''");
const originalAudio = query(
  "select row_to_json(p) from private.ai_operation_policy p where operation='transcription';",
).replaceAll("'", "''");
let a, b;
try {
  query(`begin;insert into auth.users(id,email) values('${owner}','${owner}@example.invalid');
 update private.ai_policy set enabled=true,model='concurrency-test-model',input_usd_per_million=1,output_usd_per_million=2,
 max_output_tokens=400,max_input_bytes=8000,monthly_budget_usd=(select coalesce(sum(case when status='completed' then estimated_usd else reserved_usd end),0)+0.004916 from public.ai_usage where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC');
 update private.ai_operation_policy set enabled=true,model='concurrency-audio',audio_usd_per_minute=0.009832 where operation='transcription';commit;`);
  a = session(
    `begin;select public.reserve_ai_request('${first}','${owner}','inbox_classification',repeat('e',64),20)->>'status';select 'first-held';`,
  );
  await a.until('first-held');
  b = session(
    `begin;set application_name='ai-budget-${owner}';set statement_timeout='10s';select public.reserve_ai_operation('${second}','${owner}','transcription',repeat('f',64),16000,30,'${second}')->>'status';rollback;`,
  );
  let blocked = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (
      query(
        `select exists(select 1 from pg_stat_activity where application_name='ai-budget-${owner}' and wait_event_type='Lock');`,
      ) === 't'
    ) {
      blocked = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    blocked,
    true,
    'competing requests must serialize on project policy',
  );
  a.child.stdin.end('commit;\n');
  assert.equal((await a.done).code, 0);
  b.child.stdin.end();
  const result = await b.done;
  assert.equal(result.code, 0, result.error);
  assert.match(
    result.output,
    /\bbudget\b/,
    'second request must see the committed reservation, not overspend',
  );
  assert.equal(
    query(`select count(*) from public.ai_usage where owner_id='${owner}';`),
    '1',
  );
  console.log(
    'PASS: concurrent text/audio requests serialize; only one fits the shared project cap.',
  );
} finally {
  for (const current of [a, b])
    if (current?.child.stdin.writable && !current.child.stdin.writableEnded)
      current.child.stdin.end('rollback;\n');
  await Promise.allSettled([a?.done, b?.done].filter(Boolean));
  query(`begin;delete from auth.users where id='${owner}';
 update private.ai_policy p set enabled=o.enabled,monthly_budget_usd=o.monthly_budget_usd,model=o.model,
 input_usd_per_million=o.input_usd_per_million,output_usd_per_million=o.output_usd_per_million,
 max_input_bytes=o.max_input_bytes,max_output_tokens=o.max_output_tokens
 from jsonb_populate_record(null::private.ai_policy,'${escaped}'::jsonb) o where p.singleton;
 update private.ai_operation_policy p set enabled=o.enabled,model=o.model,input_usd_per_million=o.input_usd_per_million,
 output_usd_per_million=o.output_usd_per_million,audio_usd_per_minute=o.audio_usd_per_minute,max_output_tokens=o.max_output_tokens
 from jsonb_populate_record(null::private.ai_operation_policy,'${originalAudio}'::jsonb) o where p.operation='transcription';commit;`);
}
