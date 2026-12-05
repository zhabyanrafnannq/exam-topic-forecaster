
// Screenshot per bagian (resolusi penuh, clip berdasarkan rect elemen)
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9414;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-sec-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-gpu", "--window-size=1440,1600", "--hide-scrollbars", "http://localhost:3000"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 80; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const pg = l.find(t => t.type === "page" && t.webSocketDebuggerUrl); if (pg) { wsUrl = pg.webSocketDebuggerUrl; break; } } catch {}
  await sleep(250);
}
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise(r => pend.set(i, r)); };
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.value;
await send("Page.enable"); await send("Runtime.enable");
const W = Number(process.env.W || 1440);
const MOB = W < 600;
await send("Emulation.setDeviceMetricsOverride", { width: W, height: MOB ? 844 : 900, deviceScaleFactor: 2, mobile: MOB });
await sleep(1400);
await ev(`[...document.querySelectorAll('button.ghost')].find(b=>b.textContent.includes('Isi contoh')).click()`);
await sleep(1300);
await ev(`document.querySelector('button.primary').click()`);
await sleep(3500);
const secs = await ev(`(() => {
  const out = [];
  const panels = [...document.querySelectorAll('section.panel')];
  const named = [
    ['form', document.querySelector('form')],
    ['kpi', document.querySelector('.kpis')],
    ['rank', panels.find(p => p.textContent.includes('Peringkat'))],
    ['heat', panels.find(p => p.textContent.includes('Matriks porsi'))],
    ['plan', panels.find(p => p.textContent.includes('Rencana belajar'))],
    ['terms', panels.find(p => p.textContent.includes('Kata kunci dominan'))],
    ['files', panels.find(p => p.textContent.includes('Berkas & butir'))],
  ];
  for (const [k, el] of named) {
    if (!el) { out.push([k, null]); continue; }
    const r = el.getBoundingClientRect();
    out.push([k, { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height }]);
  }
  return out;
})()`);
console.log("RAW:", JSON.stringify(secs));
console.log("panels:", await ev(`document.querySelectorAll('section.panel').length`), "hasil:", await ev(`Boolean(document.getElementById('hasil'))`));
for (const [name, rect] of (secs || [])) {
  if (!rect) { console.log("MISSING", name); continue; }
  const r = await send("Page.captureScreenshot", {
    format: "png", captureBeyondViewport: true,
    clip: { x: Math.max(rect.x - 6, 0), y: Math.max(rect.y - 6, 0), width: Math.min(rect.w + 12, W), height: rect.h + 12, scale: MOB ? 2 : 1.5 },
  });
  const f = MOB ? `msec-${name}.png` : `sec-${name}.png`;
  writeFileSync(f, Buffer.from(r.data, "base64"));
  console.log(f, Math.round(rect.w), "x", Math.round(rect.h));
}
ws.close(); chrome.kill();
