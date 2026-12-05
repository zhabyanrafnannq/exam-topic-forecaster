// Screenshot panel silabus setelah RPS diunggah, desktop + mobile.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RPS = "C:/Users/zhabyan/Downloads/25P01695-Statistika Matematika I.docx";
const W = Number(process.env.W || 1440);
const TAG = process.env.W ? "rpsm" : "rps";
const PORT = 9432;
const profile = mkdtempSync(path.join(tmpdir(), "cdp-shot-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu",
  `--window-size=${W},1400`, "--hide-scrollbars", "http://localhost:3000"], { stdio: "ignore" });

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
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
};
const send = (m, p = {}) => {
  const i = ++id;
  ws.send(JSON.stringify({ id: i, method: m, params: p }));
  return new Promise((r) => pend.set(i, r));
};
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.value;

await send("Runtime.enable");
await send("Page.enable");
if (W < 500) {
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: 900, deviceScaleFactor: 2, mobile: true });
}
await sleep(2800);

const doc = await send("DOM.getDocument", { depth: -1 });
const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#syllabus-file" });
await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: [RPS] });
await sleep(700);

const rect = await ev(`(() => { const p = document.querySelector('section.panel');
  const r = p.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; })()`);
const shot = await send("Page.captureScreenshot", {
  format: "png", captureBeyondViewport: true,
  clip: { x: Math.max(rect.x - 6, 0), y: Math.max(rect.y - 6, 0),
          width: rect.w + 12, height: rect.h + 12, scale: 1.5 },
});
const file = `${TAG}-panel.png`;
writeFileSync(file, Buffer.from(shot.data, "base64"));
console.log(JSON.stringify({ file, w: Math.round(rect.w), h: Math.round(rect.h) }));
ws.close();
chrome.kill();
