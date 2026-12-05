
// Verifikasi UI end-to-end via CDP: klik "Isi contoh", submit, baca hasil, screenshot.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const APP = process.env.APP_URL || "http://localhost:3000";
const PORT = 9411;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-etf-"));

const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,1600",
  "--hide-scrollbars", APP,
], { stdio: "ignore", detached: false });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wsUrl() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error("CDP tidak siap");
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = []; this.consoleErrors = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
        return;
      }
      if (msg.method === "Runtime.exceptionThrown") this.errors.push(msg.params.exceptionDetails?.text ?? "exception");
      if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error")
        this.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
      if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400)
        this.bad.push(`${msg.params.response.status} ${msg.params.response.url}`);
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  }
  async waitFor(expr, timeout = 20000, label = expr) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await this.eval(`Boolean(${expr})`).catch(() => false)) return true;
      await sleep(200);
    }
    throw new Error(`timeout menunggu: ${label}`);
  }
  async shot(file, opts = {}) {
    const params = { format: "png", captureBeyondViewport: true, ...opts };
    const r = await this.send("Page.captureScreenshot", params);
    writeFileSync(file, Buffer.from(r.data, "base64"));
    return file;
  }
}

const out = {};
try {
  const ws = new WebSocket(await wsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const cdp = new CDP(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Log.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1600, deviceScaleFactor: 1, mobile: false });

  await cdp.waitFor(`document.querySelector('h1')`, 20000, "judul halaman");
  out.title = await cdp.eval(`document.querySelector('h1').textContent`);
  out.submitDisabledInitially = await cdp.eval(`document.querySelector('button.primary').disabled`);

  // reset error counters setelah load awal
  await sleep(600);
  cdp.errors = []; cdp.bad = []; cdp.consoleErrors = [];
  await cdp.send("Page.reload", { ignoreCache: true });
  await cdp.waitFor(`document.querySelector('button.primary')`, 20000, "reload");
  await sleep(800);
  cdp.errors = []; cdp.bad = []; cdp.consoleErrors = [];

  // 1. klik "Isi contoh"
  await cdp.eval(`[...document.querySelectorAll('button.ghost')].find(b => b.textContent.includes('Isi contoh')).click()`);
  await cdp.waitFor(`document.querySelectorAll('.filelist li').length === 3`, 15000, "3 berkas contoh");
  out.filesLoaded = await cdp.eval(`document.querySelectorAll('.filelist li').length`);
  out.syllabusLines = await cdp.eval(`document.querySelector('#syllabus').value.split('\\n').filter(Boolean).length`);
  out.submitEnabled = await cdp.eval(`!document.querySelector('button.primary').disabled`);
  await cdp.shot("shot-01-terisi.png");

  // 2. submit
  const t0 = Date.now();
  await cdp.eval(`document.querySelector('button.primary').click()`);
  await cdp.waitFor(`document.querySelector('#hasil')`, 60000, "hasil analisis");
  out.analysisMs = Date.now() - t0;
  await cdp.waitFor(`document.querySelectorAll('table.tbl tbody tr').length > 3`, 20000, "tabel hasil");

  out.kpis = await cdp.eval(`[...document.querySelectorAll('.kpi')].map(k => k.querySelector('.label').textContent + '=' + k.querySelector('.value').textContent)`);
  out.rankRows = await cdp.eval(`[...document.querySelectorAll('table.tbl tbody tr')].filter(r => r.children.length > 3).slice(0,6).map(r => [...r.children].slice(0,3).map(c => c.innerText.trim().replace(/\\s+/g,' ')).join(' | '))`);
  out.heatCells = await cdp.eval(`document.querySelectorAll('.heat tbody td').length`);
  out.planRows = await cdp.eval(`document.querySelectorAll('.planrow').length`);
  out.terms = await cdp.eval(`document.querySelectorAll('.term').length`);
  out.hasErrorBanner = await cdp.eval(`Boolean(document.querySelector('.error'))`);

  // 3. klik baris untuk buka detail
  await cdp.eval(`document.querySelectorAll('table.tbl tbody tr')[0].click()`);
  // textContent (bukan innerText) karena .label memakai text-transform: uppercase
  await cdp.waitFor(`document.querySelectorAll('td[colspan]').length === 1`, 8000, "panel detail");
  out.detailOpened = true;
  out.detailSnippet = await cdp.eval(
    `(document.querySelector('td[colspan]').textContent || '').replace(/\\s+/g,' ').slice(0, 220)`
  );
  out.detailHasSeries = await cdp.eval(`/20\\d{2}: \\d+%/.test(document.querySelector('td[colspan]').textContent)`);

  // 4. ukur tinggi & screenshot penuh
  const h = await cdp.eval(`Math.min(document.documentElement.scrollHeight, 2400)`);
  out.pageHeight = h;
  await cdp.shot("shot-02-hasil.png", { clip: { x: 0, y: 0, width: 1440, height: h, scale: 1 } });

  // 5. viewport HP
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(700);
  await cdp.eval(`window.scrollTo(0,0)`);
  await sleep(300);
  const hp = await cdp.eval(`Math.min(document.documentElement.scrollHeight, 2200)`);
  out.mobileWidth = await cdp.eval(`document.documentElement.clientWidth`);
  out.mobileOverflow = await cdp.eval(`document.documentElement.scrollWidth > document.documentElement.clientWidth + 1`);
  out.mobileHeatCols = await cdp.eval(`(() => { const t = document.querySelector('table.heat'); if (!t) return null;
    const ths = [...t.querySelectorAll('thead th')].map(th => Math.round(th.getBoundingClientRect().left));
    return { headers: ths.length, visibleInPanel: ths.filter(x => x < document.querySelector('table.heat').closest('.tblwrap').getBoundingClientRect().right).length }; })()`);
  out.mobileRankScrollable = await cdp.eval(`(() => { const w = document.querySelector('table.tbl').closest('.tblwrap');
    return w.scrollWidth > w.clientWidth + 1; })()`);
  out.mobileRankHeaderLines = await cdp.eval(`(() => { const th = [...document.querySelectorAll('table.tbl thead th')].find(x => /TREN/i.test(x.textContent));
    return th ? Math.round(th.getBoundingClientRect().height) : null; })()`);
  await cdp.shot("shot-03-mobile.png", { clip: { x: 0, y: 0, width: 390, height: hp, scale: 2 } });

  out.jsExceptions = cdp.errors;
  out.httpErrors = cdp.bad;
  out.consoleErrors = cdp.consoleErrors;
  await cdp.send("Emulation.clearDeviceMetricsOverride");

  ws.close();
  console.log(JSON.stringify(out, null, 2));
} catch (e) {
  console.error("GAGAL:", e.message);
  console.log(JSON.stringify(out, null, 2));
  process.exitCode = 1;
} finally {
  chrome.kill();
}
