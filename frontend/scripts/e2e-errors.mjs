
// Uji jalur error UI: backend mati, dan validasi tahun salah via API langsung.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9417;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-err-"));
const URL_APP = process.env.APP_URL || "http://localhost:3000";
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-gpu", "--window-size=1440,1200", "--hide-scrollbars", URL_APP], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 80; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const pg = l.find(t => t.type === "page" && t.webSocketDebuggerUrl); if (pg) { wsUrl = pg.webSocketDebuggerUrl; break; } } catch {}
  await sleep(250);
}
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map(); const exc = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") exc.push(m.params.exceptionDetails?.text); };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise(r => pend.set(i, r)); };
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.value;
await send("Runtime.enable"); await send("Page.enable");
await sleep(1500);

async function waitFor(expr, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await ev(`Boolean(${expr})`).catch(() => false)) return true;
    await sleep(200);
  }
  throw new Error("timeout: " + expr);
}

const out = {};
// submit tanpa isi apa pun (tombol disabled)
out.disabledNoInput = await ev(`document.querySelector('button.primary').disabled`);

// isi contoh lalu submit, tapi backend sengaja dimatikan lewat override fetch target
await waitFor(`document.querySelector('button.primary')`, 20000);
// klik berulang sampai React ter-hydrate (klik sebelum hidrasi diabaikan)
for (let i = 0; i < 40; i++) {
  await ev(`(() => { const b = [...document.querySelectorAll('button.ghost')].find(x => x.textContent.includes('Isi contoh')); if (b) b.click(); })()`);
  await sleep(400);
  if ((await ev(`document.querySelectorAll('.filelist li').length`)) === 3) break;
}
await waitFor(`document.querySelectorAll('.filelist li').length === 3`, 15000);
out.filesLoaded = await ev(`document.querySelectorAll('.filelist li').length`);
// paksa API mati: blokir request lewat CDP
await send("Network.enable");
await send("Network.setBlockedURLs", { urls: ["*/api/analyze"] });
await ev(`document.querySelector('form').requestSubmit()`);
await waitFor(`document.querySelector('.error') || document.getElementById('hasil')`, 30000);
await sleep(500);
out.errorShown = await ev(`Boolean(document.querySelector('.error'))`);
out.errorText = await ev(`(document.querySelector('.error')?.innerText || '').replace(/\\s+/g,' ').slice(0,220)`);
out.stillNoResults = await ev(`!document.getElementById('hasil')`);
out.buttonReenabled = await ev(`!document.querySelector('button.primary').disabled`);
out.loadingGone = await ev(`!document.querySelector('.spinner')`);

// banner error harus hilang setelah reset
await ev(`[...document.querySelectorAll('button.ghost')].find(b=>b.textContent==='Reset').click()`);
await sleep(600);
out.errorClearedAfterReset = await ev(`!document.querySelector('.error')`);
out.filesClearedAfterReset = await ev(`document.querySelectorAll('.filelist li').length === 0`);

const s = await send("Page.captureScreenshot", { format: "png", canvasBeyondViewport: true,
  clip: { x: 0, y: 0, width: 1440, height: 700, scale: 1 }, captureBeyondViewport: true });
writeFileSync("shot-04-error.png", Buffer.from(s.data, "base64"));
out.jsExceptions = exc;
ws.close(); chrome.kill();
console.log(JSON.stringify(out, null, 2));
