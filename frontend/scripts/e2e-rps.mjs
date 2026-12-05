// Uji alur "unggah RPS asli": pilih berkas .docx lewat input file,
// pastikan pratinjau nama muncul dan analisis memakai bab dari RPS.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9431;
const RPS = "C:/Users/zhabyan/Downloads/25P01695-Statistika Matematika I.docx";
const profile = mkdtempSync(path.join(tmpdir(), "cdp-rps-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu",
  "--window-size=1440,1400", "--hide-scrollbars", process.env.APP_URL || "http://localhost:3000"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 80; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const pg = l.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (pg) { wsUrl = pg.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const pend = new Map();
const jsExceptions = [];
const httpErrors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown")
    jsExceptions.push((m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "").slice(0, 200));
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400)
    httpErrors.push(`${m.params.response.status} ${m.params.response.url.split("/").pop()}`);
};
const send = (m, p = {}) => {
  const i = ++id;
  ws.send(JSON.stringify({ id: i, method: m, params: p }));
  return new Promise((r) => pend.set(i, r));
};
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.value;
async function waitFor(expr, t = 25000) {
  const s = Date.now();
  while (Date.now() - s < t) { if (await ev(`Boolean(${expr})`).catch(() => false)) return true; await sleep(200); }
  throw new Error("timeout menunggu: " + expr);
}

await send("Runtime.enable");
await send("Network.enable");
await send("Page.enable");
await sleep(3000);

const out = {};

// 1) pilih berkas RPS lewat DOM.setFileInputFiles
const doc = await send("DOM.getDocument", { depth: -1 });
const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#syllabus-file" });
if (!node.nodeId) throw new Error("input #syllabus-file tidak ditemukan");
await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: [RPS] });
await sleep(600);

out.rpsNameShown = await ev(`(() => { const el = document.querySelector('.rpsname');
  return el ? el.textContent.replace('\u00d7','').trim() : null; })()`);
out.textareaEmpty = await ev(`document.querySelector('#syllabus').value.trim().length === 0`);

// 2) isi 3 berkas soal contoh lewat tombol demo
for (let i = 0; i < 30; i++) {
  await ev(`(() => { const b = [...document.querySelectorAll('button.ghost')]
    .find(x => x.textContent.includes('Isi contoh')); if (b) b.click(); })()`);
  await sleep(350);
  if ((await ev(`document.querySelectorAll('.filelist li').length`)) >= 3) break;
}
await waitFor(`document.querySelectorAll('.filelist li').length >= 3`);
// "Isi contoh" mengisi teks silabus juga; kosongkan agar jalur RPS yang diuji
await ev(`(() => { const ta = document.querySelector('#syllabus');
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, ''); ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(300);
out.textareaCleared = await ev(`document.querySelector('#syllabus').value.trim().length === 0`);
out.submitEnabledWithRpsOnly = await ev(`(() => { const b = document.querySelector('form button.primary');
  return b ? !b.disabled : null; })()`);

// 3) kirim
await ev(`document.querySelector('form').requestSubmit()`);
await waitFor(`document.querySelectorAll('table.tbl tbody tr').length > 0`);
await sleep(400);

out.kpis = await ev(`[...document.querySelectorAll('.kpi')].map(e => e.innerText.replace(/[\\s]+/g, ' ').trim())`);
out.rankRows = await ev(`[...document.querySelectorAll('table.tbl tbody tr')].slice(0, 6)
  .map(tr => [...tr.children].slice(0, 3).map(td => td.innerText.replace(/[\\s]+/g, ' ').trim()).join(' | '))`);
out.heatCells = await ev(`document.querySelectorAll('table.heat td').length`);
out.rankHeader = await ev(`document.querySelectorAll('table.tbl tbody tr').length`);
out.errorBanner = await ev(`(() => { const e = document.querySelector('.error'); return e ? e.innerText.slice(0,200) : null; })()`);
out.jsExceptions = jsExceptions;
out.httpErrors = httpErrors;
console.log(JSON.stringify(out, null, 2));
ws.close();
chrome.kill();
