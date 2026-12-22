import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// Local-only: unrelated projects and linked databases are never addressed.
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
  const r = spawnSync('docker', args, {
    input: sql,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(r.status, 0, r.stderr || r.error?.message);
  return r.stdout.trim();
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
            () => reject(Error('Timed out waiting for ' + text)),
            10000,
          );
          timer.unref();
        }),
      ]);
    },
  };
}
const claim = randomUUID(),
  source = randomUUID();
let review, edit;
query(`insert into public.knowledge_claims(id,title,body,kind) values('${claim}','Concurrency fixture','Fictional test content','reference');
insert into public.knowledge_sources(id,title,url,source_type,publisher,source_version) values('${source}','Concurrency fixture','https://example.invalid/fixture','individual','Test-only','1');
insert into public.knowledge_claim_sources values('${claim}','${source}','supports','Fictional citation');`);
try {
  review = session(
    `begin;select public.review_knowledge_claim('${claim}','limited','Fictional human review');select 'review-held';`,
  );
  await review.until('review-held');
  edit = session(
    `set application_name='knowledge-review-${claim}';set statement_timeout='10s';update public.knowledge_sources set title='Changed during review' where id='${source}';`,
  );
  let blocked = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (
      query(
        `select exists(select 1 from pg_stat_activity where application_name='knowledge-review-${claim}' and wait_event_type='Lock');`,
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
    'source edits must wait for the in-flight claim review',
  );
  review.child.stdin.end('commit;\n');
  assert.equal((await review.done).code, 0);
  edit.child.stdin.end();
  const rejected = await edit.done;
  assert.notEqual(rejected.code, 0);
  assert.match(rejected.error, /Keep reviewed source metadata/);
  assert.equal(
    query(`select title from public.knowledge_sources where id='${source}';`),
    'Concurrency fixture',
  );
  console.log(
    'PASS: concurrent source edit waits for review and cannot invalidate its evidence silently.',
  );
} finally {
  if (review?.child.stdin.writable && !review.child.stdin.writableEnded)
    review.child.stdin.end('rollback;\n');
  if (edit?.child.stdin.writable && !edit.child.stdin.writableEnded)
    edit.child.stdin.end();
  await Promise.allSettled([review?.done, edit?.done].filter(Boolean));
  query(
    `update public.knowledge_claims set status='draft' where id='${claim}';delete from public.knowledge_claims where id='${claim}';delete from public.knowledge_sources where id='${source}';`,
  );
}
