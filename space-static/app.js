import { analyze, detectYear } from "./engine.js";

const $ = (id) => document.getElementById(id);
const MAX_FILES = 15, MAX_BYTES = 6 * 1024 * 1024;
const state = { files: [] };

const PRESET = `Distribusi Bersama | distribusi bersama, distribusi marjinal, distribusi bersyarat
Fungsi Pembangkit Momen | fungsi pembangkit momen, mgf, momen
Nilai Harapan Bersyarat | nilai harapan bersyarat, ekspektasi bersyarat, E(X|Y)
Peubah Acak Diskrit | peubah acak diskrit, distribusi binomial, distribusi poisson, geometrik
Distribusi Kontinu | distribusi kontinu, fungsi kepadatan peluang, distribusi kumulatif, eksponensial
Kekonvergenan | kekonvergenan, deret, barisan, limit`;

const SAMPLES = {
"UTS-Statmat-2022.txt": "# --- Ujian Tengah Semester - Statistika Matematika I - 2022 ---\nHalaman 1 dari 2\n\n1. Diketahui peubah acak X berdistribusi binomial dengan n = 10 dan p = 0,3.\n   Tentukan nilai harapan dan ragam dari X. (20 poin)\n2. Hitunglah fungsi pembangkit momen dari distribusi Poisson dengan parameter lambda.\n   Uraikan langkah penurunannya. (20 poin)\n3. Jelaskan perbedaan distribusi diskrit dan distribusi kontinu, berikan masing-masing\n   dua contoh. (15 poin)\n4. Sebuah peubah acak kontinu memiliki fungsi kepadatan peluang f(x) = 2x untuk 0 < x < 1.\n   Tentukan fungsi distribusi kumulatif dan hitung P(0,25 < X < 0,5). (25 poin)\n5. Tentukan nilai harapan bersyarat E(X|Y) bila distribusi bersama diberikan dalam tabel. (20 poin)\n",
"UTS-Statmat-2023.txt": "# --- Ujian Tengah Semester - Statistika Matematika I - 2023 ---\nHalaman 1 dari 2\n\n1. Peubah acak X berdistribusi Poisson dengan parameter lambda. Tentukan nilai harapan,\n   ragam, dan fungsi pembangkit momen dari X. (25 poin)\n2. Diberikan fungsi kepadatan peluang bersama f(x,y) = x + y pada 0 < x < 1 dan 0 < y < 1.\n   Tentukan distribusi marginal X dan distribusi bersyarat Y jika diketahui X = x. (25 poin)\n3. Hitunglah peluang sebuah peubah acak binomial dengan n = 20, p = 0,4 bernilai paling\n   sedikit 8. Gunakan pendekatan yang sesuai. (20 poin)\n4. Tentukan nilai harapan bersyarat E(Y|X) serta buktikan sifat linearitas nilai harapan. (20 poin)\n5. Jelaskan sifat fungsi distribusi kumulatif dan berikan contoh peubah acak kontinu. (10 poin)\n",
"UTS-Statmat-2024.txt": "# --- Ujian Tengah Semester - Statistika Matematika I - 2024 ---\nHalaman 1 dari 2\n\n1. Tentukan fungsi pembangkit momen dari distribusi binomial dan gunakan untuk menghitung\n   nilai harapan serta ragam. (25 poin)\n2. Peubah acak X berdistribusi Poisson. Hitung P(X = 3) bila lambda = 2,5 dan tentukan\n   fungsi pembangkit momennya. (20 poin)\n3. Diberikan fungsi kepadatan peluang bersama. Tentukan distribusi marginal, distribusi\n   bersyarat, dan nilai harapan bersyarat E(Y|X). (30 poin)\n4. Buktikan bahwa nilai harapan bersyarat bersifat linear terhadap peubah acak. (15 poin)\n5. Jelaskan konsep kekonvergenan dalam peluang dan berikan satu contoh penerapannya. (10 poin)\n"
};

/* ------------------------------------------------------------ pembaca berkas */
async function readPdf(file) {
  const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.9.155/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.9.155/build/pdf.worker.min.mjs";
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    // Kelompokkan item ke baris berdasarkan koordinat Y. Tanpa ini, semua teks
    // satu halaman menempel jadi satu baris dan pemecah soal bernomor gagal.
    const lines = [];
    for (const it of content.items) {
      if (typeof it.str !== "string" || !it.transform) continue;
      const y = it.transform[5];
      const x = it.transform[4];
      let line = lines.find((l) => Math.abs(l.y - y) <= 2.5);
      if (!line) { line = { y, items: [] }; lines.push(line); }
      line.items.push({ x, s: it.str });
    }
    lines.sort((a1, b1) => b1.y - a1.y);
    for (const line of lines) {
      line.items.sort((a1, b1) => a1.x - b1.x);
      pages.push(line.items.map((i) => i.s).join(" ").replace(/\s+/g, " ").trim());
    }
    pages.push("");
  }
  return pages.filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
}

async function readFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return await readPdf(file);
  return await file.text();
}

function fmtSize(b) {
  return b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(0) + " KB" : (b / 1048576).toFixed(1) + " MB";
}

function renderFiles() {
  const ul = $("filelist");
  ul.innerHTML = "";
  state.files.forEach((f, i) => {
    const li = document.createElement("li");
    const yr = f.year || detectYear(f.name, f.text);
    li.innerHTML = `<span class="nm"></span><span class="yr"></span><button class="rm" title="Hapus">×</button>`;
    li.querySelector(".nm").textContent = f.name;
    li.querySelector(".nm").title = `${f.name} — ${fmtSize(f.size)}`;
    li.querySelector(".yr").textContent = yr || "tahun?";
    li.querySelector(".rm").onclick = () => { state.files.splice(i, 1); renderFiles(); };
    ul.appendChild(li);
  });
}

async function addFiles(list) {
  hideAlerts();
  const incoming = [...list];
  let added = 0;
  const problems = [];
  for (const file of incoming) {
    if (state.files.length >= MAX_FILES) { problems.push(`Batas ${MAX_FILES} berkas tercapai.`); break; }
    if (file.size > MAX_BYTES) { problems.push(`${file.name}: lebih dari 6 MB.`); continue; }
    if (state.files.some((f) => f.name === file.name && f.size === file.size)) { continue; }
    try {
      const text = await readFile(file);
      if (!text.trim()) { problems.push(`${file.name}: tidak ada teks terbaca (mungkin hasil scan).`); continue; }
      state.files.push({ name: file.name, text, size: file.size, year: null });
      added++;
    } catch (err) {
      problems.push(`${file.name}: ${err.message || err}`);
    }
  }
  renderFiles();
  if (problems.length) showWarn(problems);
  return added;
}

/* ------------------------------------------------------------ util UI */
function hideAlerts() {
  $("alert").classList.add("hidden");
  $("warnbox").classList.add("hidden");
}
function showErr(msg) {
  const box = $("alert");
  box.innerHTML = "";
  box.textContent = msg;
  box.classList.remove("hidden");
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}
function showWarn(items) {
  const box = $("warnbox");
  box.innerHTML = "<b>Catatan</b><ul></ul>";
  const ul = box.querySelector("ul");
  for (const it of items) {
    const li = document.createElement("li");
    li.textContent = it;
    ul.appendChild(li);
  }
  box.classList.remove("hidden");
}

const num = (v, d = 1) => v.toFixed(d).replace(".", ",");
const pct = (v, d = 1) => num(v * 100, d) + "%";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SIGNAL_ID = { hot: "panas", rising: "naik", cooling: "turun", stable: "stabil" };
const PRIORITY_CLS = { Wajib: "wajib", Prioritas: "prioritas" };

/* ------------------------------------------------------------ render */
function heatCell(v, count) {
  // lebar bar = porsi sesungguhnya (0-100% kolom), supaya bisa dibanding antar-tahun
  const w = v > 0 ? Math.max(v * 100, 2) : 0;
  const label = v > 0 ? (v * 100).toFixed(0) + "%" : "\u2013";
  return `<td class="cell${v > 0 ? "" : " zero"}" title="${count} soal">`
    + (v > 0 ? `<span class="hbar" style="width:${w.toFixed(1)}%"></span>` : "")
    + `<b>${label}</b></td>`;
}

function render(r) {
  const root = $("results");
  const m = r.meta;

  const kpis = [
    ["Bab dinilai", m.topics, `${m.questions_matched} soal terpetakan`],
    ["Berkas ujian", m.exams, m.years.length ? `${m.years[0]}–${m.years.at(-1)}` : "tahun tak terbaca"],
    ["Soal terbaca", m.questions_detected, `${pct(m.match_rate)} cocok`],
    ["Rata-rata / ujian", m.avg_questions_per_exam, "butir soal"],
  ];

  const rankHtml = r.topics.map((t) => {
    const cls = PRIORITY_CLS[t.priority] || "";
    const width = Math.max(t.probability / (r.topics[0].probability || 1) * 100, 2);
    const terms = t.evidence_terms.slice(0, 4).map((e) => `<span class="term">${esc(e.term)}</span>`).join("");
    return `<article class="topic ${cls}">
      <div class="rk">${t.rank}</div>
      <div>
        <div class="tname">${esc(t.name)}</div>
        <div class="bar"><i style="width:${width.toFixed(1)}%"></i></div>
        <div class="meta">
          <span class="pill ${t.signal}">${SIGNAL_ID[t.signal] || t.signal}</span>
          <span>hadir ${t.support_years}/${m.years.length || r.meta.exams} ujian</span>
          <span>${t.questions_total} soal</span>
          <span>tren ${t.trend > 0 ? "+" : ""}${num(t.trend * 100)}pp</span>
          ${t.gap_years !== null ? `<span>terakhir ${t.last_seen}</span>` : ""}
          ${terms}
        </div>
      </div>
      <div class="prob">${pct(t.probability)}<small>${esc(t.priority)}</small></div>
    </article>`;
  }).join("");

  const heatHead = r.matrix.years.map((y) => `<th style="text-align:center">${y || "?"}</th>`).join("");
  const heatRows = r.matrix.rows.map((row, i) => {
    const cells = row.values.map((v, j) => heatCell(v, r.matrix.counts[i].values[j])).join("");
    const t = r.topics.find((x) => x.id === row.id) || {};
    return `<tr><td class="tpc">${esc(row.name)}</td>${cells}<td class="num">${pct(t.probability || 0)}</td></tr>`;
  }).join("");

  const planHtml = r.study_plan.blocks.map((b) => `
    <div class="block">
      <div>
        <div class="bt">${esc(b.topic)}</div>
        <div class="br">${esc(b.reason)} &middot; &plusmn;${b.expected_questions} soal</div>
      </div>
      <div class="hrs">${(b.share_of_study_time * r.study_plan.hours_budget).toFixed(1)}<small>JAM</small></div>
    </div>`).join("");

  const asgRows = r.assignments.slice(0, 40).map((a) => `
    <tr>
      <td class="num">${a.year || "?"}</td>
      <td>${esc(a.topic)}</td>
      <td class="num">${num(a.score, 2)}</td>
      <td style="color:var(--dim);font-size:11.5px;max-width:420px;overflow:hidden;text-overflow:ellipsis">${esc(a.preview)}</td>
    </tr>`).join("");

  const termChips = r.top_terms.map((t) => `<span class="term">${esc(t.term)}</span>`).join("");

  root.innerHTML = `
  <div class="sectionhead"><h3>Ringkasan</h3><span class="note">${esc(m.engine)}</span></div>
  <div class="kpis">${kpis.map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${esc(s)}</div></div>`).join("")}</div>

  <div class="sectionhead"><h3>Peringkat bab</h3><span class="note">peluang muncul di ujian berikutnya</span></div>
  <div class="rank">${rankHtml}</div>

  <div class="sectionhead"><h3>Peta bobot per tahun</h3><span class="note">porsi nilai tiap bab pada setiap ujian</span></div>
  <div class="heat">
    <table>
      <thead><tr><th>Bab</th>${heatHead}<th style="text-align:right">Peluang</th></tr></thead>
      <tbody>${heatRows}</tbody>
    </table>
    <div class="legend"><i></i> lebar bar = porsi nilai bab pada ujian tahun itu (0&ndash;100% dari seluruh nilai) &nbsp;&middot;&nbsp; &ndash; = tidak muncul di tahun tersebut &nbsp;&middot;&nbsp; <b style="color:#93c5fd">Peluang</b> = peluang muncul di ujian berikutnya (Markov + historis + tren), bukan rata-rata kolom</div>
  </div>

  <div class="sectionhead"><h3>Rencana belajar 20 jam</h3><span class="note">${esc(r.study_plan.note)}</span></div>
  <div class="plan">${planHtml}</div>

  <div class="sectionhead"><h3>Jejak audit</h3><span class="note">setiap butir soal dan bab yang dipilihnya</span></div>
  <details>
    <summary>Lihat ${r.assignments.length} penetapan soal &rarr; bab</summary>
    <div class="inner">
      <p>Skor = cosine similarity antara TF-IDF soal dan TF-IDF bab. Ambang cocok <code>${m.params.match_threshold}</code>. Skor di bawah ambang tidak dihitung.</p>
      <table>
        <thead><tr><th>Tahun</th><th>Bab</th><th style="text-align:right">Skor</th><th>Cuplikan soal</th></tr></thead>
        <tbody>${asgRows}</tbody>
      </table>
    </div>
  </details>
  <details>
    <summary>Kata paling berpengaruh</summary>
    <div class="inner">
      <p>Kata yang paling banyak menyumbang bobot pada soal yang sudah dipetakan.</p>
      <div class="meta" style="gap:7px">${termChips}</div>
    </div>
  </details>
  <details>
    <summary>Parameter &amp; rumus</summary>
    <div class="inner">
      <p>Semua angka di halaman ini berasal dari rumus di bawah — tidak ada model terlatih, tidak ada API.</p>
      <div class="formula">
        <div>skor soal→bab = cosine(<b>TF-IDF(soal)</b>, TF-IDF(bab + 3×kata kunci))</div>
        <div>bobot tahun y = &Sigma; nilai soal yang jatuh di bab itu, per ujian</div>
        <div>markov = ${m.params.persistence}×p(ujian terakhir) + ${1 - m.params.persistence}×transisi bab berurutan</div>
        <div>historis = &Sigma; p(y) &times; ${m.params.recency_decay}^(tahun terbaru − y), dihaluskan Dirichlet α=${m.params.dirichlet_alpha}</div>
        <div>tren = p(terakhir) + 0.7 &times; kemiringan regresi linier p(y)</div>
        <div>peluang = 0.46×markov + 0.34×historis + 0.20×tren &nbsp;&rarr;&nbsp; dinormalkan &Sigma;=1</div>
      </div>
    </div>
  </details>
  <details>
    <summary>Berkas yang dianalisis</summary>
    <div class="inner">
      <table><thead><tr><th>Berkas</th><th style="text-align:right">Tahun</th><th style="text-align:right">Soal</th></tr></thead>
      <tbody>${r.exams.map((e) => `<tr><td>${esc(e.file)}</td><td class="num">${e.year || "?"}</td><td class="num">${e.questions}</td></tr>`).join("")}</tbody></table>
    </div>
  </details>
  `;
  root.classList.remove("hidden");
  root.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ------------------------------------------------------------ aksi */
function run() {
  hideAlerts();
  const syl = $("syllabus").value.trim();
  if (!syl) return showErr("Silabus masih kosong. Tempel daftar bab, satu per baris.");
  if (!state.files.length) return showErr("Belum ada berkas soal. Unggah text soal UTS/UAS, atau klik \"Muat 3 contoh ujian\".");

  const btn = $("btn-run");
  btn.disabled = true;
  btn.textContent = "Menghitung…";
  setTimeout(() => {
    try {
      const exams = state.files.map((f) => ({ label: f.name, text: f.text, year: f.year }));
      const r = analyze(syl, exams);
      if (r.warnings.length) showWarn(r.warnings);
      render(r);
    } catch (err) {
      showErr(err.message || String(err));
      $("results").classList.add("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Analisis sekarang";
    }
  }, 30);
}

$("btn-run").onclick = run;
$("btn-preset").onclick = () => { $("syllabus").value = PRESET; hideAlerts(); };
$("btn-clear-syl").onclick = () => { $("syllabus").value = ""; };
$("btn-clear-files").onclick = () => { state.files = []; renderFiles(); hideAlerts(); };
$("btn-samples").onclick = () => {
  state.files = Object.entries(SAMPLES).map(([name, text]) => ({ name, text, size: text.length, year: null }));
  renderFiles();
  hideAlerts();
};
$("btn-reset").onclick = () => {
  $("syllabus").value = PRESET;
  state.files = Object.entries(SAMPLES).map(([name, text]) => ({ name, text, size: text.length, year: null }));
  renderFiles();
  $("results").classList.add("hidden");
  hideAlerts();
  window.scrollTo({ top: 0, behavior: "smooth" });
};

const drop = $("drop"), input = $("file");
drop.onclick = () => input.click();
drop.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } };
input.onchange = async () => { await addFiles(input.files); input.value = ""; };
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", async (e) => { await addFiles(e.dataTransfer.files); });

$("syllabus").value = PRESET;
