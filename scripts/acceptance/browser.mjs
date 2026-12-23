import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { removeOwnedProfile } from './support.mjs';
import { ids, installFixture, testApiUrl } from './fixture.mjs';
import { inspectAudio } from '../../packages/ai/src/audio.ts';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
export async function runBrowserChecks({ browser, url, artifacts }) {
  const profile = await mkdtemp(join(artifacts, 'browser-profile-'));
  const child = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--guest',
      '--disable-sync',
      '--disable-features=msImplicitSignin',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let socket,
    sequence = 0;
  const pending = new Map();
  const externalRequests = [];
  let spawnError;
  child.on('error', (error) => {
    spawnError = error;
  });
  const closed = new Promise((done) => child.once('close', done));
  function call(method, params = {}) {
    return new Promise((done, fail) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        fail(Error('Browser request timed out: ' + method));
      }, 15000);
      pending.set(id, { done, fail, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result.value;
  }
  async function until(expression) {
    let lastError;
    for (let i = 0; i < 300; i++) {
      try {
        if (await evaluate(`Boolean(document.body && (${expression}))`)) return;
      } catch (error) {
        lastError = error.message;
      }
      await pause(150);
    }
    throw Error(
      'Timed out: ' + expression + (lastError ? ' (' + lastError + ')' : ''),
    );
  }
  async function click(label) {
    await until(
      `(()=>{const e=[...document.querySelectorAll('[role=button]')].filter(e=>e.checkVisibility()&&!e.closest('[aria-hidden="true"]')).reverse().find(e=>e.innerText===${JSON.stringify(label)}||e.getAttribute('aria-label')===${JSON.stringify(label)});return e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true';})()`,
    );
    const point = await evaluate(
      `(()=>{const e=[...document.querySelectorAll('[role=button]')].filter(e=>e.checkVisibility()&&!e.closest('[aria-hidden="true"]')).reverse().find(e=>e.innerText===${JSON.stringify(label)}||e.getAttribute('aria-label')===${JSON.stringify(label)});if(!e)throw Error('Missing button: '+${JSON.stringify(label)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...point,
      button: 'left',
      clickCount: 1,
    });
    await pause(100);
  }
  async function enter(label, value) {
    await evaluate(
      `(()=>{const e=[...document.querySelectorAll('input,textarea')].filter(e=>e.checkVisibility()).reverse().find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)});if(!e)throw Error('Missing input: '+${JSON.stringify(label)});Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  }
  const screenshot = async (name) =>
    writeFile(
      join(artifacts, name + '.png'),
      Buffer.from(
        (await call('Page.captureScreenshot', { captureBeyondViewport: false }))
          .data,
        'base64',
      ),
    );
  try {
    let port;
    for (let i = 0; i < 160; i++) {
      if (spawnError) throw spawnError;
      try {
        port = (
          await readFile(join(profile, 'DevToolsActivePort'), 'utf8')
        ).split(/\r?\n/)[0];
        break;
      } catch {
        await pause(250);
      }
    }
    assert.ok(port, 'Chrome/Edge did not start a debugging session.');
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(
      (r) => r.json(),
    );
    socket = new WebSocket(
      targets.find((t) => t.type === 'page').webSocketDebuggerUrl,
    );
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = fail;
    });
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Fetch.requestPaused') {
        const { requestId, request } = message.params;
        if (
          request.url ===
          testApiUrl +
            '/storage/v1/object/sign/garage-media/voice-fixture.wav?token=synthetic'
        ) {
          const audio = Buffer.alloc(16044);
          audio.write('RIFF');
          audio.writeUInt32LE(16036, 4);
          audio.write('WAVEfmt ', 8);
          audio.writeUInt32LE(16, 16);
          audio.writeUInt16LE(1, 20);
          audio.writeUInt16LE(1, 22);
          audio.writeUInt32LE(8000, 24);
          audio.writeUInt32LE(16000, 28);
          audio.writeUInt16LE(2, 32);
          audio.writeUInt16LE(16, 34);
          audio.write('data', 36);
          audio.writeUInt32LE(16000, 40);
          void call('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [
              { name: 'Content-Type', value: 'audio/wav' },
              { name: 'Access-Control-Allow-Origin', value: '*' },
            ],
            body: audio.toString('base64'),
          });
          return;
        }
        const allowed = new URL(request.url).origin === new URL(url).origin;
        if (!allowed) externalRequests.push(request.url);
        void call(
          allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
          allowed
            ? { requestId }
            : { requestId, errorReason: 'BlockedByClient' },
        ).catch(() => {});
        return;
      }
      if (!message.id) return;
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.fail(Error(message.error.message));
      else request.done(message.result);
    };
    socket.onclose = () => {
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.fail(Error('Browser disconnected.'));
      }
      pending.clear();
    };
    await call('Page.enable');
    await call('Fetch.enable', {
      patterns: [{ urlPattern: 'http://*' }, { urlPattern: 'https://*' }],
    });
    await call('Runtime.enable');
    await call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call('Page.addScriptToEvaluateOnNewDocument', {
      source: `(${installFixture.toString()})(${JSON.stringify(testApiUrl)},${JSON.stringify(ids)});`,
    });
    await call('Page.navigate', { url: url + '/more' });
    await until("document.body.innerText.includes('Private References')");
    await click('Private References');
    await until("document.body.innerText.includes('Save a reference')");
    await click('Save a reference');
    await until(
      '!!document.querySelector(\'input[aria-label="Reference title"]\')',
    );
    await enter('Reference title', 'Browser private research');
    await enter('Reference URL', 'javascript:alert(1)');
    await click('Save reference');
    await until("document.body.innerText.includes('valid HTTP(S) URL')");
    await enter('Reference URL', 'https://example.invalid/private');
    await click('Notes and context (optional)');
    await enter('Reference notes', 'Confirmed user note');
    await click('forum');
    await click('Swapped browser fixture');
    await click('Notes and context (optional)');
    await click('Save reference');
    await until(
      "document.body.innerText.includes('Reference could not be saved')",
    );
    await evaluate('window.__acceptance.failSave=false');
    await click('Save reference');
    await until("document.body.innerText.includes('Open original URL')");
    const saves = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/save_private_reference')).map(c=>c.body)",
    );
    assert.equal(saves.length, 2);
    assert.deepEqual(saves[0], saves[1]);
    assert.equal(saves[0].context_vehicle_id, ids.vehicle);
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('Private · Unverified')",
      ),
      true,
    );
    await click('Open original URL');
    assert.equal(
      await evaluate('window.__acceptance.opened.at(-1)'),
      'https://example.invalid/private',
    );
    await click('Archive reference');
    await until("document.body.innerText.includes('Restore reference')");
    await click('Restore reference');
    await until("document.body.innerText.includes('Archive reference')");
    await click('Edit reference');
    await until(
      '!!document.querySelector(\'input[aria-label="Reference title"]\')',
    );
    await enter('Reference title', 'Edited private research');
    await click('Save reference');
    await until(
      "document.body.innerText.includes('Edited private research') && document.body.innerText.includes('Open original URL')",
    );
    await screenshot('reference-success');
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('/functions/'))",
      ),
      false,
    );
    await click('Optional source assistance');
    await click('Summarize saved source text');
    await until("document.body.innerText.includes('AI-selected excerpts')");
    assert.equal(
      await evaluate("document.body.innerText.includes('Unverified')"),
      true,
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('publish')||c.path.includes('create_task'))",
      ),
      false,
    );
    await screenshot('source-assistance-success');
    // Task and Inbox entry points retain their context without an acknowledgement dialog.
    await evaluate(
      `history.pushState({},'',${JSON.stringify('/tasks/' + ids.task)});window.dispatchEvent(new PopStateEvent('popstate'));`,
    );
    await until(
      "document.body.innerText.includes('Task research and References')",
    );
    await click('Task research and References');
    await until("document.body.innerText.includes('Save a reference')");
    await click('Save a reference');
    await until(
      '!!document.querySelector(\'input[aria-label="Reference title"]\')',
    );
    await enter('Reference title', 'Task context research');
    await click('Save reference');
    await until("document.body.innerText.includes('Linked Task')");
    const taskSave = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/save_private_reference')).at(-1).body",
    );
    assert.equal(taskSave.context_task_id, ids.task);
    assert.equal(taskSave.context_vehicle_id, ids.vehicle);
    await evaluate(
      "history.pushState({},'','/inbox');window.dispatchEvent(new PopStateEvent('popstate'));",
    );
    await until("document.body.innerText.includes('Original Inbox research')");
    await click('Classify capture as Research');
    await until(
      '!!document.querySelector(\'input[aria-label="Reference title"]\')',
    );
    assert.equal(
      await evaluate(
        'document.querySelector(\'input[aria-label="Reference URL"]\').value',
      ),
      'https://example.invalid/research',
    );
    await click('Save reference');
    await until(
      "document.body.innerText.includes('Original capture and attachments')",
    );
    const captureSave = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/save_private_reference')).at(-1).body",
    );
    assert.equal(captureSave.source_inbox_id, ids.capture);
    assert.equal(captureSave.requested_reference_id, ids.capture);
    assert.equal(captureSave.context_vehicle_id, ids.vehicle);
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('publish')||c.path.includes('create_task'))",
      ),
      false,
    );
    await call('Page.navigate', {
      url: url + '/knowledge?vehicleId=' + ids.vehicle,
    });
    await until(
      "document.body.innerText.includes('M50 fixture') && document.body.innerText.includes('S13 fixture')",
    );
    await click('M50 fixture');
    await until("document.body.innerText.includes('Original sources')");
    const body = await evaluate('document.body.innerText');
    for (const text of [
      'Evidence: Limited',
      'Applicability: Exact',
      'not proof that your vehicle has this fault',
      'Contrary report',
      'Conflicting evidence is preserved',
    ])
      assert.ok(body.includes(text), text);
    await click('Contrary report');
    assert.equal(
      await evaluate('window.__acceptance.opened.at(-1)'),
      'https://example.invalid/contrary',
    );
    await click('Review and applicability details');
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('AI contributes zero evidence')",
      ),
      true,
    );
    await screenshot('knowledge-success');
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    await call('Page.navigate', {
      url: url + '/knowledge?vehicleId=' + ids.stock,
    });
    await until(
      "document.body.innerText.includes('No published claims match')",
    );
    assert.equal(
      await evaluate("document.body.innerText.includes('M50 fixture')"),
      false,
    );
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    await call('Page.navigate', { url: url + '/work-plans/' + ids.plan });
    await until("document.body.innerText.includes('Source: M50 fixture')");
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('input')].some(e=>e.getAttribute('aria-label')==='New Work Plan checklist step'&&e.checkVisibility())",
      ),
      false,
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('accept_')||c.path.includes('create_task'))",
      ),
      false,
    );
    await evaluate(
      "[...document.querySelectorAll('[role=button]')].find(e=>e.innerText==='Source: M50 fixture'&&e.checkVisibility()).scrollIntoView({block:'center'})",
    );
    await screenshot('knowledge-work-success');
    await click('Later');
    await until("document.body.innerText.includes('Deferred')");
    await click('Not relevant');
    await until(
      "!document.body.innerText.includes('Related work suggestions')",
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.filter(c=>c.path.endsWith('/record_recommendation_feedback')).length",
      ),
      2,
    );
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    await call('Page.navigate', { url: url + '/work-plans/' + ids.plan });
    await until("document.body.innerText.includes('Source: M50 fixture')");
    await click('Add to plan');
    await until(
      "document.body.innerText.includes('Recommendations are temporarily unavailable')",
    );
    await evaluate('window.__acceptance.failAcceptance=false');
    await click('Add to plan');
    await until(
      "!document.body.innerText.includes('Related work suggestions') && document.body.innerText.includes('Recommended Task added')",
    );
    const acceptedSaves = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/accept_sourced_work_plan_recommendation')).map(c=>c.body)",
    );
    assert.equal(acceptedSaves.length, 2);
    assert.deepEqual(acceptedSaves[0], acceptedSaves[1]);
    assert.deepEqual(acceptedSaves[0].requested_claim_ids, [ids.engine]);
    await evaluate(
      `history.pushState({},'',${JSON.stringify('/tasks/' + ids.task)});window.dispatchEvent(new PopStateEvent('popstate'));`,
    );
    await until(
      "document.body.innerText.includes('Knowledge sources saved with this work')",
    );
    await click('Knowledge sources saved with this work');
    await until("document.body.innerText.includes('M50 fixture · Version 1')");
    await screenshot('knowledge-source-success');
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('create_task')||c.path.includes('create_maintenance')||c.path.includes('publish'))",
      ),
      false,
    );
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    await evaluate(
      `history.pushState({},'',${JSON.stringify('/vehicles/' + ids.vehicle + '/maintenance')});window.dispatchEvent(new PopStateEvent('popstate'));`,
    );
    await until("document.body.innerText.includes('+ Add manual routine')");
    await click('+ Add manual routine');
    await until(
      "document.body.innerText.includes('Use a reviewed source template (optional)')",
    );
    await click('Use a reviewed source template (optional)');
    await click('Browser manual source review');
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.endsWith('/create_maintenance_rule_once'))",
      ),
      false,
    );
    await click('Save routine');
    await until(
      "document.body.innerText.includes('Maintenance is unavailable')",
    );
    await evaluate('window.__acceptance.failRoutineSave=false');
    await click('Save routine');
    await until(
      "document.body.innerText.includes('Browser manual source review')&&!document.body.innerText.includes('Add a manual routine')",
    );
    const routineSaves = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/create_maintenance_rule_once')).map(c=>c.body)",
    );
    assert.equal(routineSaves.length, 2);
    assert.deepEqual(routineSaves[0], routineSaves[1]);
    assert.deepEqual(routineSaves[0].rule_schedule, { mode: 'manual' });
    assert.ok(routineSaves[0].requested_creation_id);
    assert.equal(await evaluate('window.__acceptance.routineWrites'), 1);
    assert.equal(
      await evaluate("document.body.innerText.includes('Overdue (')"),
      false,
    );
    await screenshot('maintenance-template-success');
    await call('Page.navigate', { url: url + '/more' });
    await until("document.body.innerText.includes('Test the app')");
    await click('Optional AI');
    await until("document.body.innerText.includes('Monthly project cap')");
    await click('Off');
    await click('Save AI mode');
    await until("document.body.innerText.includes('selection is retained')");
    assert.equal(
      await evaluate("document.body.innerText.includes('Off (selected)')"),
      true,
    );
    await evaluate('window.__acceptance.failAIModeSave=false');
    await click('Save AI mode');
    await until("document.body.innerText.includes('AI mode saved')");
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.filter(c=>c.path.endsWith('/save_ai_mode')).length",
      ),
      2,
    );
    await screenshot('ai-settings-success');
    await call('Page.navigate', { url: url + '/inbox' });
    await until("document.body.innerText.includes('Original Inbox research')");
    assert.equal(
      await evaluate("document.body.innerText.includes('rules; no AI call')"),
      true,
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('/functions/'))",
      ),
      false,
    );
    await evaluate(
      "window.__acceptance.capture.raw_text='Corner after the weekend';window.__acceptance.capture.saved_url=null",
    );
    await click('Refresh Garage Inbox');
    await until("document.body.innerText.includes('Request AI suggestion')");
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('/functions/'))",
      ),
      false,
    );
    await click('Request AI suggestion');
    await until("document.body.innerText.includes('AI is off')");
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('Corner after the weekend')",
      ),
      true,
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('process_inbox')||c.path.includes('create_task'))",
      ),
      false,
    );
    await screenshot('ai-inbox-success');
    await call('Page.navigate', { url: url + '/ai-settings' });
    await until("document.body.innerText.includes('Monthly project cap')");
    await evaluate('window.__acceptance.failAIModeSave=false');
    await click('On-demand');
    await click('Save AI mode');
    await until("document.body.innerText.includes('AI mode saved')");
    await click('Operation availability');
    await until(
      "document.body.innerText.includes('Voice transcription: not configured')",
    );
    await call('Page.navigate', { url: url + '/voice-notes' });
    await until("document.body.innerText.includes('Voice note:')");
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('/functions/'))",
      ),
      false,
    );
    await click(
      await evaluate(
        "[...document.querySelectorAll('[role=button]')].find(e=>e.innerText.startsWith('Voice note:')).innerText",
      ),
    );
    await until(
      "document.body.innerText.includes('Play voice note')&&document.body.innerText.includes('Transcribe voice note')",
    );
    assert.equal(
      await evaluate(
        "window.__acceptance.calls.some(c=>c.path.includes('/functions/'))",
      ),
      false,
    );
    await click('Transcribe voice note');
    await until(
      "document.body.innerText.includes('optional operation could not finish')",
    );
    assert.equal(
      await evaluate("document.body.innerText.includes('Play voice note')"),
      true,
    );
    await evaluate('window.__acceptance.failTranscriptRequest=false');
    await click('Transcribe voice note');
    await until("document.body.innerText.includes('Machine heard part 123')");
    await click('Edit transcript');
    await enter('Voice transcript', 'Owner corrected part 321');
    await click('Save transcript');
    await until(
      "document.body.innerText.includes('Transcript could not be saved')",
    );
    assert.equal(
      await evaluate(
        'document.querySelector(\'textarea[aria-label="Voice transcript"]\').value',
      ),
      'Owner corrected part 321',
    );
    await evaluate('window.__acceptance.failTranscriptSave=false');
    await click('Save transcript');
    await until(
      "document.body.innerText.includes('Edited transcript')&&document.body.innerText.includes('Owner corrected part 321')",
    );
    const voiceSaves = await evaluate(
      "window.__acceptance.calls.filter(c=>c.path.endsWith('/save_audio_transcript')).map(c=>c.body)",
    );
    assert.equal(voiceSaves.length, 2);
    assert.deepEqual(voiceSaves[0], voiceSaves[1]);
    assert.equal(await evaluate('window.__acceptance.voiceWrites'), 1);
    await screenshot('voice-transcript-success');
    const recorded = await call('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
      expression: `(async()=>{
      const audio=new AudioContext();await audio.resume();const dest=audio.createMediaStreamDestination();const source=audio.createOscillator();source.connect(dest);source.start();
      const recorder=new MediaRecorder(dest.stream,{mimeType:'audio/webm;codecs=opus'}),chunks=[];
      const done=new Promise(resolve=>{recorder.ondataavailable=e=>chunks.push(e.data);recorder.onstop=resolve;});
      recorder.start();await new Promise(resolve=>setTimeout(resolve,350));recorder.stop();await done;source.stop();dest.stream.getTracks().forEach(t=>t.stop());await audio.close();
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    })()`,
    });
    if (recorded.exceptionDetails)
      throw Error(
        'Browser recorder interoperability check failed: ' +
          recorded.exceptionDetails.text,
      );
    const encoded = Buffer.from(recorded.result.value);
    const inspection = inspectAudio(encoded);
    assert.equal(inspection.mime, 'audio/webm');
    await writeFile(join(artifacts, 'browser-voice.webm'), encoded);
    await call('Page.navigate', { url: url + '/validation' });
    await until(
      "document.body.innerText.includes('0 of 13 owner checks passed')",
    );
    await click('AI off leaves core usable: mark Passed');
    await until(
      "document.body.innerText.includes('1 of 13 owner checks passed')",
    );
    await click('AI off leaves core usable: mark Needs work');
    await until(
      "document.body.innerText.includes('0 of 13 owner checks passed')&&document.body.innerText.includes('Owner result: Needs work')",
    );
    await call('Page.navigate', { url: url + '/validation' });
    await until("document.body.innerText.includes('Owner result: Needs work')");
    await click('Core garage');
    await until(
      "document.body.innerText.includes('Capture and keyboard (iPhone)')",
    );
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('Owner result: Passed')",
      ),
      false,
      'browser never passes physical-device checks',
    );
    await screenshot('owner-validation-success');
    assert.deepEqual(await evaluate('window.__acceptance.unexpected'), []);
    assert.deepEqual(
      externalRequests,
      [],
      'browser requests must remain on the isolated local site',
    );
    return {
      status: 'passed',
      viewport: '390x844',
      data: 'synthetic browser responses; local PostgreSQL tested separately',
      checks: [
        'navigation',
        'URL validation/open action',
        'same-ID retry',
        'retained notes/Vehicle',
        'archive/restore/edit',
        'Task context',
        'Inbox Research context',
        'no automatic publication/work',
        'S13/M50 independence',
        'FR-S exclusion',
        'evidence/applicability/source/conflict/disclaimer presentation',
        'Knowledge work suggestions: source, deferred/rejected feedback, explicit same-payload retry, retained Task provenance',
        'Work Plan optional controls collapsed and empty suggestions omitted',
        'explicit manual source-template selection, same-ID lost-response retry, one routine and unknown history',
        'AI settings failed-save retry, server Off fallback, zero-AI rule classification and unchanged Inbox capture',
        'owner validation local persistence, corrected results and physical-device checks remain pending',
        'explicit source excerpts, failed transcription with retained audio, editable transcript lost-response retry, browser-encoded Opus interoperability',
      ],
    };
  } catch (error) {
    if (socket?.readyState === 1) {
      await screenshot('browser-failure').catch(() => {});
      await writeFile(
        join(artifacts, 'browser-failure.json'),
        JSON.stringify(
          {
            error: error.message,
            text: await evaluate('document.body.innerText').catch(() => null),
            fixture: await evaluate('window.__acceptance').catch(() => null),
          },
          null,
          2,
        ),
      );
    }
    throw error;
  } finally {
    if (socket?.readyState === 1) await call('Browser.close').catch(() => {});
    socket?.close();
    await Promise.race([closed, pause(3000)]);
    if (child.exitCode === null) child.kill();
    await removeOwnedProfile(artifacts, profile);
  }
}
