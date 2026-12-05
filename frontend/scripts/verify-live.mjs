// Verifikasi deployment live: backend /health + /api/analyze, frontend HTML + JS/HTTP error.
// Pakai: node scripts/verify-live.mjs https://xxx.onrender.com https://xxx.vercel.app
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [API, WEB] = [process.argv[2] || process.env.API, process.argv[3] || process.env.WEB];
if (!API || !WEB) { console.error("usage: node verify-live.mjs <api-url> <web-url>"); process.exit(2); }

const out = { api: API, web: WEB, checks: {}, errors: [] };
const ok = (name, val, extra) => { out.checks[name] = extra === undefined ? val : { pass: val, ...extra }; };

// 1) health
let health;
try {
  const r = await fetch(`${API}/health`);
  health = { status: r.status, body: await r.json().catch(() => null) };
} catch (e) { health = { status: 0, error: String(e).slice(0, 160) }; }
ok("health", health.status === 200 && health.body?.status === "healthy", health);

// 2) CORS preflight dari origin web
let pre;
try {
  const r = await fetch(`${API}/api/analyze`, {
    method: "OPTIONS",
    headers: { Origin: WEB, "Access-Control-Request-Method": "POST" },
  });
  pre = { status: r.status, allowOrigin: r.headers.get("access-control-allow-origin") };
} catch (e) { pre = { status: 0, error: String(e).slice(0, 160) }; }
ok("cors", pre.status < 400 && !!pre.allowOrigin, pre);

// 3) analyze nyata via sampel
let an;
try {
  const fd = new FormData();
  const syl = [
    "Distribusi Bersama | distribusi bersama, marjinal, bersyarat",
    "Fungsi Pembangkit Momen | fungsi pembangkit momen, mgf",
    "Nilai Harapan Bersyarat | harapan bersyarat, ekspektasi",
    "Peubah Acak Diskrit | peubah acak diskrit, pmf",
    "Distribusi Kontinu | distribusi kontinu, pdf, cdf",
    "Kekonvergenan | konvergen, kekonvergenan",
  ].join("\n");
  fd.append("syllabus", syl);
  // endpoint mewajibkan minimal satu berkas soal
  const q = await (await fetch(`${WEB}/samples/UTS-Statmat-2024.txt`)).text();
  fd.append("files", new Blob([q], { type: "text/plain" }), "UTS-Statmat-2024.txt");
  fd.append("files", new Blob([q], { type: "text/plain" }), "UTS-Statmat-2023.txt");
  const r = await fetch(`${API}/api/analyze`, { method: "POST", body: fd });
  an = { status: r.status, body: await r.json().catch(() => null) };
} catch (e) { an = { status: 0, error: String(e).slice(0, 200) }; }
const sum = an.body?.topics ? an.body.topics.reduce((a, t) => a + t.probability, 0) : null;
ok("analyze", an.status === 200 && !!an.body?.topics?.length,
   { status: an.status, topics: an.body?.topics?.length ?? 0,
     probSum: sum === null ? null : Number(sum.toFixed(4)),
     detail: an.status === 422 ? an.body?.detail : undefined });

// 4) frontend: HTML + error JS/HTTP lewat CDP
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9455;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-live-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu",
  "--window-size=1440,1400", "--hide-scrollbars", WEB], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 100; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const pg = l.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (pg) { wsUrl = pg.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(250);
}
const jsExceptions = [], httpErrors = [], consoleErrors = [];
if (wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") {
      jsExceptions.push(m.params.exceptionDetails?.exception?.description?.split("\n")[0] ?? "exception");
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      consoleErrors.push((m.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 140));
    }
    if (m.method === "Network.responseReceived") {
      const r = m.params.response;
      if (r.status >= 400) httpErrors.push(`${r.status} ${r.url.slice(0, 100)}`);
    }
  };
  const send = (m, p = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: m, params: p })); return new Promise((r) => pend.set(i, r)); };
  const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.value;
  await send("Runtime.enable"); await send("Network.enable"); await send("Page.enable");
  await sleep(4000);
  const title = await ev("document.title");
  const hydrated = await ev("!!document.querySelector('form') && !!document.querySelector('#syllabus-file')");
  const btn = await ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => /Analisis/i.test(x.textContent||'')); return b ? { text: b.textContent.trim(), visible: b.getBoundingClientRect().height > 0 } : null; })()`);
  ok("frontend", !!title && hydrated === true, { title, hydrated, analyzeButton: btn });
  ok("jsExceptions", jsExceptions.length === 0, { count: jsExceptions.length, sample: jsExceptions.slice(0, 3) });
  ok("httpErrors", httpErrors.length === 0, { count: httpErrors.length, sample: httpErrors.slice(0, 5) });
  ok("consoleErrors", consoleErrors.length === 0, { count: consoleErrors.length, sample: consoleErrors.slice(0, 3) });
  ws.close();
} else {
  ok("frontend", false, { error: "CDP tidak tersambung" });
}
chrome.kill();
if (jsExceptions.length) out.errors.push(...jsExceptions);
if (httpErrors.length) out.errors.push(...httpErrors);
console.log(JSON.stringify(out, null, 2));
