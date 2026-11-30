// Dev-only playtest (NOT shipped in game/): opens the game in headless Chrome over CDP,
// clicks to start, then plays both fighters with real keyboard events until the match has
// a winner, collecting every console error and page exception on the way.
// Usage: node scripts/playtest.mjs [--port 8081]

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A tiny redirector page: this Chromium build blocks a navigation to localhost from
 * about:blank (Local Network Access checks treat it as public-to-local), but a
 * navigation from a file:// page is local-to-local and passes.
 */
function redirectorFor(url, tag) {
  const path = join('/tmp', `ember-redirect-${tag}.html`);
  writeFileSync(path, `<!doctype html><meta charset="utf-8"><script>location.replace(${JSON.stringify(url)});</script>\n`);
  return `file://${path}`;
}

const here = new URL('..', import.meta.url).pathname;
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.split('=')[1] ?? 8081);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`DevTools did not answer at ${url}`);
}

const server = spawn(process.execPath, ['serve.ts', '--port', String(port)], { cwd: here, stdio: 'ignore' });
// This Chromium build refuses to start without a WebGL domain policy (a Hatch hardening
// switch): hand it the dev-only policy file beside this script, with its SHA-256.
const policyPath = join(here, 'scripts', 'webgl-policy.txt');
const policySha = createHash('sha256').update(readFileSync(policyPath)).digest('hex');
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-proxy-server',
  '--window-size=1280,720', '--remote-debugging-port=9223',
  `--user-data-dir=/tmp/ember-chrome-playtest`,
  `--hatch-webgl-allowed-domains-file=${policyPath}`,
  `--hatch-webgl-allowed-domains-sha256=${policySha}`,
  'about:blank',
], { stdio: 'ignore' });

const errors = [];
let failed = false;
try {
  const version = await getJson('http://127.0.0.1:9223/json/version');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    if (data.id !== undefined && pending.has(data.id)) {
      pending.get(data.id)(data);
      pending.delete(data.id);
    } else if (data.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${data.params.exceptionDetails.text} ${data.params.exceptionDetails.exception?.description ?? ''}`);
    } else if (data.method === 'Runtime.consoleAPICalled' && (data.params.type === 'error' || data.params.type === 'warning')) {
      errors.push(`console.${data.params.type}: ${data.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    } else if (data.method === 'Log.entryAdded' && data.params.entry.level === 'error') {
      errors.push(`log: ${data.params.entry.text} ${data.params.entry.url ?? ''}`);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, (data) => {
      if (data.error) reject(new Error(`${method}: ${data.error.message}`));
      else resolve(data.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });

  // Create the target at a file:// redirector (see redirectorFor above): navigating
  // to localhost from about:blank is blocked by Local Network Access checks.
  const { targetId } = await send('Target.createTarget', { url: redirectorFor(`http://127.0.0.1:${port}/`, 'playtest') });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, (data) => {
      if (data.error) reject(new Error(`${method}: ${data.error.message}`));
      else resolve(data.result);
    });
    ws.send(JSON.stringify({ id, sessionId, method, params }));
  });
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Log.enable');
  await s('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(1500);

  const state = async () => {
    const { result } = await s('Runtime.evaluate', { expression: 'window.__ember ? window.__ember.state() : null', returnByValue: true });
    return result?.value ?? null;
  };

  // Click the title screen to start.
  await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
  await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
  await sleep(2200); // intro banner
  console.log('after start:', JSON.stringify(await state()));

  const key = async (type, code, keyName) => {
    await s('Input.dispatchKeyEvent', { type, code, key: keyName });
  };
  const tap = async (code, keyName, ms = 70) => {
    await key('keyDown', code, keyName);
    await sleep(ms);
    await key('keyUp', code, keyName);
  };
  const hold = async (code, keyName) => key('keyDown', code, keyName);
  const release = async (code, keyName) => key('keyUp', code, keyName);

  const deadline = Date.now() + 150000;
  let lastLog = 0;
  let winner = null;
  let iteration = 0;
  while (Date.now() < deadline) {
    const st = await state();
    if (st === null) throw new Error('window.__ember missing — the game did not boot');
    if (st.matchWinner !== null) {
      winner = st.matchWinner;
      break;
    }
    if (Date.now() - lastLog > 5000) {
      console.log(JSON.stringify(st));
      lastLog = Date.now();
    }
    if (st.phase === 'fight') {
      iteration += 1;
      // Walk toward the opponent (never assume who is on which side: a jump-over
      // swaps them, and walking the wrong way strands both fighters at the walls).
      const p1LeftOfP2 = st.p1x < st.p2x;
      await hold(p1LeftOfP2 ? 'KeyD' : 'KeyA', p1LeftOfP2 ? 'd' : 'a');
      await hold(p1LeftOfP2 ? 'ArrowLeft' : 'ArrowRight', p1LeftOfP2 ? 'ArrowLeft' : 'ArrowRight');
      await sleep(700);
      await release(p1LeftOfP2 ? 'KeyD' : 'KeyA', p1LeftOfP2 ? 'd' : 'a');
      await release(p1LeftOfP2 ? 'ArrowLeft' : 'ArrowRight', p1LeftOfP2 ? 'ArrowLeft' : 'ArrowRight');
      await tap('KeyG', 'g');
      await tap('Period', '.');
      await tap('KeyF', 'f');
      await tap('Comma', ',');
      await tap('KeyH', 'h');
      await tap('Slash', '/');
      // Only jump now and then: a jump-over swaps the fighters' sides.
      if (iteration % 5 === 0) {
        await tap('KeyW', 'w', 120);
        await tap('ArrowUp', 'ArrowUp', 120);
      }
    } else {
      await sleep(400);
    }
  }
  const final = await state();
  console.log('final:', JSON.stringify(final));
  if (winner === null) {
    failed = true;
    console.error('PLAYTEST FAILED: no match winner within the time budget');
  } else {
    console.log(`PLAYTEST OK: match winner is ${winner}`);
  }
  if (errors.length > 0) {
    failed = true;
    console.error(`PLAYTEST FAILED: ${errors.length} console/page error(s):`);
    for (const e of errors) console.error('  ', e);
  } else {
    console.log('PLAYTEST OK: no console errors or page exceptions');
  }
  await send('Target.closeTarget', { targetId });
  ws.close();
} catch (err) {
  failed = true;
  console.error(`PLAYTEST ERROR: ${err.message}`);
} finally {
  chrome.kill();
  server.kill();
}
process.exit(failed ? 1 : 0);
