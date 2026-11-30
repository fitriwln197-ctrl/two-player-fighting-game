// Dev-only screenshot tool (NOT shipped in game/): serves game/, opens each ?shot= scene
// in headless Chrome over CDP, waits for window.__shotReady, and saves a JPEG.
// Usage: node scripts/shot.mjs [--port 8080]
// Reads the shot list from shots.json and writes into screenshots/.

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv.find((a) => a.startsWith('--port='))?.split('=')[1] ?? 8080);
const shots = JSON.parse(new (await import('node:fs')).readFileSync(join(here, 'shots.json'), 'utf8'));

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
const chrome = spawn('/opt/meta-chromium/chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1280,720', '--remote-debugging-port=9222', 'about:blank',
], { stdio: 'ignore' });

let failed = false;
try {
  const version = await getJson('http://127.0.0.1:9222/json/version');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const events = [];
  ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    if (data.id !== undefined && pending.has(data.id)) {
      pending.get(data.id)(data);
      pending.delete(data.id);
    } else if (data.method) {
      events.push(data);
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

  for (const shot of shots) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    // Session-scoped calls go through the browser session with sessionId attached.
    const sessionSend = (method, params = {}) => new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, (data) => {
        if (data.error) reject(new Error(`${method}: ${data.error.message}`));
        else resolve(data.result);
      });
      ws.send(JSON.stringify({ id, sessionId, method, params }));
    });
    await sessionSend('Page.enable');
    await sessionSend('Runtime.enable');
    await sessionSend('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await sessionSend('Page.navigate', { url: `http://127.0.0.1:${port}/${shot.query}` });
    let ready = false;
    for (let i = 0; i < 60 && !ready; i += 1) {
      await sleep(250);
      const { result } = await sessionSend('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true });
      ready = result?.value === true;
    }
    if (!ready) throw new Error(`${shot.name}: __shotReady never became true`);
    let quality = 88;
    let data;
    for (;;) {
      const shotResult = await sessionSend('Page.captureScreenshot', { format: 'jpeg', quality });
      data = Buffer.from(shotResult.data, 'base64');
      if (data.length <= 250 * 1024 || quality <= 50) break;
      quality -= 12;
    }
    const outPath = join(here, 'screenshots', shot.name);
    writeFileSync(outPath, data);
    console.log(`${shot.name}: ${data.length} bytes (quality ${quality})`);
    await send('Target.closeTarget', { targetId });
  }
  ws.close();
} catch (err) {
  failed = true;
  console.error(err.message);
} finally {
  chrome.kill();
  server.kill();
}
process.exit(failed ? 1 : 0);
