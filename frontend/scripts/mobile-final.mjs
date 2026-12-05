
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9416;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-mf-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--disable-gpu", "--window-size=1440,900", "--hide-scrollbars", "http://localhost:3000"], { stdio: "ignore" });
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
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(1400);
await ev(`[...document.querySelectorAll('button.ghost')].find(b=>b.textContent.includes('Isi contoh')).click()`);
await sleep(1300);
await ev(`document.querySelector('button.primary').click()`);
await sleep(3500);
async function shotEl(sel, file, pad = 6) {
  const r = await ev(`(() => { const el = ${sel}; if(!el) return null; const b = el.getBoundingClientRect();
    return {x:b.left+window.scrollX, y:b.top+window.scrollY, w:b.width, h:b.height}; })()`);
  if (!r) { console.log("MISS", file); return; }
  const s = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
    clip: { x: Math.max(r.x - pad, 0), y: Math.max(r.y - pad, 0), width: r.w + pad*2, height: r.h + pad*2, scale: 2 } });
  writeFileSync(file, Buffer.from(s.data, "base64"));
  console.log(file, Math.round(r.w), "x", Math.round(r.h));
}
await shotEl(`document.querySelector('table.heat')`, "mf-heat.png", 4);
// geser tabel peringkat ke kanan lalu capture
await ev(`document.querySelector('table.tbl').closest('.tblwrap').scrollLeft = 280`);
await sleep(400);
await shotEl(`document.querySelector('table.tbl').closest('.tblwrap')`, "mf-rank-scrolled.png", 4);
await ev(`document.querySelector('table.tbl').closest('.tblwrap').scrollLeft = 0`);
await sleep(300);
await shotEl(`document.querySelector('.kpis')`, "mf-kpi.png", 4);
ws.close(); chrome.kill();
