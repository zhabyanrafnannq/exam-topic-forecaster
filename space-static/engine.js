/* Mesin analisis silabus & prediksi tren soal — port JavaScript 1:1 dari
   backend/app (Python). Berjalan penuh di browser: tanpa server, tanpa GPU,
   tanpa LLM. Deterministik: masukan sama -> keluaran sama. */

export const ALPHA = 0.6;
export const RECENCY_DECAY = 0.85;
export const MATCH_THRESHOLD = 0.06;
export const MAX_TOPICS = 60;
export const MAX_EXAMS = 15;
export const PERSISTENCE = 0.35;

const STOPWORDS = new Set(`yang dan di ke dari untuk pada dengan dalam adalah ini itu
atau juga akan dapat telah sudah oleh sebagai karena agar bila
jika maka sehingga namun tetapi serta antara tanpa bagi terhadap
secara lebih sangat tidak bukan ada ialah merupakan harus bisa
para kami kita anda mereka dia ia saya saat ketika bagaimana
mengapa apa apakah berapa semua setiap suatu sebuah hal cara
contoh berikut tersebut diberi diberikan misal misalkan andaikan
anggap penerapan terapkan gunakan yaitu yakni supaya umum khusus
lain lainnya saja hanya masih perlu soal jawaban jawab jelaskan
sebutkan hitung hitunglah uraikan berikan tuliskan tentukan tentukanlah
buatlah buat gambarkan lengkapi bandingkan deskripsikan definisikan
masing masing-masing poin bobot nilai skor benar salah pilihlah
pilih kerjakan lakukan carilah terangkan nyatakan susunlah susun
apabila bilamana perhatikan diketahui diminta selesaikan`.split(/\s+/));

const PREFIXES = ["memperkan","diperkan","berke","menge","penge",
  "meng","meny","mem","men","peng","peny","pem","pen",
  "di","ter","ber","pe","per","se","ke","me","be"];
const SUFFIXES = ["kannya","annya","nya","kan","lah","kah","pun","an","ku","mu"];

const KEEP = new Set(`distribusi diskrit kontinu bersyarat bersama peluang peubah pembangkit bangkit momen
ragam harapan nilai variabel acak sampel populasi hipotesis parameter estimasi estimator
interval uji regresi korelasi kovariansi variansi kuartil median modus mean rata simpangan
baku normal binomial poisson geometrik eksponensial gamma beta uniform seragam
marginal gabungan likelihood posterior prior bayes fisher kendall spearman pearson
matriks vektor skalar baris kolom invers determinan transpose jacobian hessian gradien
turunan integral diferensial limit deret barisan konvergen divergen kontinuitas
transformasi laplace fourier konvolusi periode amplitudo frekuensi fasa
bilangan bulat cacah asli rasional irasional kompleks riil real imajiner
fungsi relasi himpunan grup ring lapangan isomorfisme homomorfisme
linear linearitas kuadrat pangkat akar logaritma eksponen trigonometri
data datum observasi survei sampling sensus kuesioner wawancara
probabilitas peluang kejadian ruang contoh saling bebas saling lepas
semesta keanggotaan partisi kombinatorik permutasi kombinasi faktorial
waktu deret stasioner autokorelasi musiman moving average peramalan
hipotesa signifikansi galat galatbaku residu korelasi koefisien
silabus kurikulum kompetensi capaian indikator materi pokok subpokok`.split(/\s+/));

const EN_TO_ID = {
  distribution:"distribusi", random:"acak", variable:"peubah", probability:"peluang",
  density:"kepadatan", cumulative:"kumulatif", function:"fungsi", mass:"massa",
  expectation:"harapan", expected:"harapan", value:"nilai", mean:"rata",
  variance:"ragam", moment:"momen", generating:"pembangkit", joint:"bersama",
  marginal:"marginal", conditional:"bersyarat", independent:"bebas",
  independence:"bebas", correlation:"korelasi", covariance:"kovariansi",
  covarian:"kovariansi", discrete:"diskrit", continuous:"kontinu", normal:"normal",
  binomial:"binomial", poisson:"poisson", gamma:"gamma", uniform:"seragam",
  exponential:"eksponensial", geometric:"geometrik", sample:"sampel",
  population:"populasi", hypothesis:"hipotesis", parameter:"parameter",
  estimation:"estimasi", estimator:"estimator", interval:"interval",
  confidence:"kepercayaan", test:"uji", regression:"regresi", linear:"linear",
  matrix:"matriks", vector:"vektor", limit:"limit", convergence:"kekonvergenan",
  converge:"konvergen", series:"deret", sequence:"barisan", integral:"integral",
  derivative:"turunan", transformation:"transformasi", skewness:"kemiringan",
  kurtosis:"kurtosis", median:"median", mode:"modus", quartile:"kuartil",
  percentile:"persentil", support:"pendukung", event:"kejadian", space:"ruang",
  proof:"bukti", prove:"bukti", show:"tunjuk", calculate:"hitung", find:"tentu",
  determine:"tentu", given:"diberi", whether:"apakah",
};

const ID_TO_EN = {};
for (const [en, id] of Object.entries(EN_TO_ID)) {
  if (!(id in ID_TO_EN)) ID_TO_EN[id] = en;
}

export function expandBilingual(tokens) {
  const out = [...tokens];
  for (const t of tokens) {
    const alt = EN_TO_ID[t] || ID_TO_EN[t];
    if (alt && !out.includes(alt)) out.push(alt);
  }
  return out;
}

export function stripAccents(text) {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x00-\x7F]/g, "");
}

export function lightStem(word) {
  if (word.length <= 6 || KEEP.has(word)) return word;
  for (const suf of SUFFIXES) {
    if (word.endsWith(suf) && word.length - suf.length >= 5) {
      word = word.slice(0, word.length - suf.length);
      break;
    }
  }
  if (KEEP.has(word)) return word;
  for (const pre of PREFIXES) {
    if (!word.startsWith(pre)) continue;
    const rest = word.slice(pre.length);
    if (rest.length < 5 || KEEP.has(rest)) continue;
    const vowel = (c) => "aeiou".includes(c);
    if (!vowel(rest[0]) && !vowel(rest[1])) continue;
    word = rest;
    break;
  }
  return word;
}

export function tokenize(text) {
  let t = stripAccents(String(text || "").toLowerCase());
  t = t.replace(/[^a-z0-9\s]/g, " ");
  const out = [];
  for (const raw of t.split(/\s+/)) {
    if (!raw || raw.length < 3 || /^\d+$/.test(raw)) continue;
    if (STOPWORDS.has(raw)) continue;
    const tok = lightStem(raw);
    if (tok.length < 3 || STOPWORDS.has(tok)) continue;
    out.push(tok);
  }
  return out;
}

/* ---------------------------------------------------------------- TF-IDF */
export class TfidfSpace {
  constructor(docs, minDf = 1) {
    this.vocab = new Map();
    const df = new Map();
    for (const toks of docs) {
      for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
    }
    const terms = [...df.keys()].sort((a, b) => (df.get(b) - df.get(a)) || (a < b ? -1 : a > b ? 1 : 0));
    for (const t of terms) {
      if (df.get(t) >= minDf) this.vocab.set(t, this.vocab.size);
    }
    this.idf = new Float64Array(this.vocab.size);
    const n = Math.max(docs.length, 1);
    for (const [t, i] of this.vocab) {
      this.idf[i] = Math.log((1.0 + n) / (1.0 + df.get(t))) + 1.0;
    }
  }

  transform(docs) {
    const rows = docs.length, cols = this.vocab.size;
    const m = new Float64Array(rows * cols);
    for (let r = 0; r < rows; r++) {
      const toks = docs[r];
      if (!toks || !toks.length) continue;
      const counts = new Map();
      for (const t of toks) counts.set(t, (counts.get(t) || 0) + 1);
      let norm = 0;
      for (const [t, c] of counts) {
        const j = this.vocab.get(t);
        if (j === undefined) continue;
        const v = (1.0 + Math.log(c)) * this.idf[j];
        m[r * cols + j] = v;
        norm += v * v;
      }
      norm = Math.sqrt(norm);
      if (norm > 0) for (let j = 0; j < cols; j++) m[r * cols + j] /= norm;
    }
    return { m, rows, cols };
  }
}

export function cosine(a, b) {
  // kedua matriks sudah ternormalisasi L2 -> cukup dot product
  const out = new Float64Array(a.rows * b.rows);
  for (let i = 0; i < a.rows; i++) {
    for (let k = 0; k < b.rows; k++) {
      let s = 0;
      for (let j = 0; j < a.cols; j++) s += a.m[i * a.cols + j] * b.m[k * b.cols + j];
      out[i * b.rows + k] = s;
    }
  }
  return { m: out, rows: a.rows, cols: b.rows };
}

/* ---------------------------------------------------------------- silabus */
const LEADING_NO = /^\s*(?:bab|pertemuan|topik|materi)?\s*\d+[.)]?\s*[-–:]?\s*/i;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s*/;
const HEADER_LINE = /^\s*(?:no\.?|daftar|silabus|rps|mata kuliah|capaian)\b/i;

export function parseSyllabus(raw) {
  const text = String(raw || "").trim();
  if (!text) throw new Error("Silabus/RPS masih kosong. Tempel daftar bab beserta kata kuncinya.");

  if (text[0] === "[" || text[0] === "{") {
    let data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error("JSON silabus tidak valid: " + e.message); }
    const items = Array.isArray(data) ? data : data.topics;
    if (!Array.isArray(items)) throw new Error('JSON silabus harus berupa daftar bab atau {"topics": [...]}.');
    const topics = [];
    for (const it of items) {
      let name = "", kws = [];
      if (typeof it === "string") name = it;
      else if (it && typeof it === "object") {
        name = String(it.name || it.nama || it.bab || "").trim();
        kws = it.keywords || it.kata_kunci || [];
        if (typeof kws === "string") kws = kws.split(/[,;]/);
      }
      if (!name) continue;
      topics.push({ id: "", name, keywords: kws.map((k) => String(k).trim()).filter(Boolean) });
    }
    return finalizeTopics(topics);
  }

  const topics = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (line.length < 3 || HEADER_LINE.test(line)) continue;
    let name = line, kwPart = "";
    if (line.includes("|")) [name, kwPart] = [line.split("|")[0], line.split("|").slice(1).join("|")];
    else if (line.includes(";")) [name, kwPart] = [line.split(";")[0], line.split(";").slice(1).join(";")];
    else if ((line.match(/,/g) || []).length >= 2) {
      const parts = line.split(",").map((p) => p.trim());
      name = parts[0]; kwPart = parts.slice(1).join(",");
    }
    const kws = kwPart ? kwPart.split(/[,;]/).map((k) => k.trim()).filter(Boolean) : [];
    name = BULLET.test(name) ? name.replace(BULLET, "") : name;
    name = name.replace(LEADING_NO, "").replace(/^[\s\-–:]+|[\s\-–:]+$/g, "").trim();
    if (!name) continue;
    topics.push({ id: "", name, keywords: kws });
  }
  return finalizeTopics(topics);
}

function finalizeTopics(topics) {
  const unique = new Map();
  for (const t of topics) {
    const key = t.name.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!key) continue;
    if (unique.has(key)) {
      const base = unique.get(key);
      for (const k of t.keywords) if (!base.keywords.includes(k)) base.keywords.push(k);
    } else unique.set(key, t);
  }
  const list = [...unique.values()];
  if (!list.length) throw new Error('Tidak ada bab yang terbaca. Tulis satu bab per baris, misalnya "Integral Lipat".');
  if (list.length > MAX_TOPICS) throw new Error(`Terlalu banyak bab (${list.length}). Maksimal ${MAX_TOPICS} per analisis.`);
  list.forEach((t, i) => { t.id = "t" + i; });
  return list;
}

/* ---------------------------------------------------------------- soal */
const NUM_LINE = /(^|\n)[ \t]*(\d{1,2})[.)][ \t]+(?=\S)/g;

function cleanHeaders(text) {
  const lines = text.split(/\r?\n/);
  const headerNoise = /^\s*(halaman|page)\s*\d+(\s*(dari|of)\s*\d+)?\s*$|^\s*\d+\s*$/i;
  const kept = lines.filter((l) => !headerNoise.test(l));
  const norm = kept.map((l) => l.replace(/\s+/g, " ").trim().toLowerCase());
  const counts = new Map();
  for (const n of norm) if (n.length >= 3 && n.length <= 60) counts.set(n, (counts.get(n) || 0) + 1);
  const out = [];
  kept.forEach((line, i) => {
    const n = norm[i];
    if ((counts.get(n) || 0) >= 3 && n.length <= 60) return;
    out.push(line);
  });
  return out.join("\n");
}

export function splitQuestions(text) {
  const t = cleanHeaders(String(text || ""));
  const marks = [];
  NUM_LINE.lastIndex = 0;
  let m;
  while ((m = NUM_LINE.exec(t)) !== null) marks.push({ index: m.index + (m[1] ? m[1].length : 0), num: parseInt(m[2], 10) });

  const seq = [];
  let expect = 1;
  for (const mk of marks) {
    if (mk.num === expect || (mk.num === 1 && expect === 1)) { seq.push(mk); expect = mk.num + 1; }
    else if (mk.num === 1 && seq.length >= 2) { seq.push(mk); expect = 2; }
  }

  if (seq.length < 2) {
    const blocks = t.split(/\n\s*\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    if (blocks.length >= 2) return blocks.filter((b) => b.length > 25).slice(0, 60);
    const single = t.trim();
    return single.length > 25 ? [single] : [];
  }

  const out = [];
  for (let i = 0; i < seq.length; i++) {
    const start = seq[i].index;
    const end = i + 1 < seq.length ? seq[i + 1].index : t.length;
    let chunk = t.slice(start, end).trim();
    chunk = chunk.replace(/^[ \t]*\d{1,2}[.)][ \t]+/, "").trim();
    if (chunk.length >= 20) out.push(chunk);
  }
  return out.slice(0, 80);
}

export function questionWeight(text) {
  const m = /\(?\s*(\d{1,3})\s*(poin|point|pts|nilai|bobot|%)/i.exec(String(text || ""));
  if (m) {
    const v = parseFloat(m[1]);
    if (v >= 1 && v <= 100) return v;
  }
  return 1.0;
}

export function detectYear(filename, text = "") {
  let m = /(20\d{2})/.exec(filename || "");
  if (m) return parseInt(m[1], 10);
  const pairs = [...String(text || "").matchAll(/(20\d{2})\s*\/\s*(20\d{2})/g)];
  if (pairs.length) return parseInt(pairs[0][2], 10);
  m = /(20\d{2})/.exec(text || "");
  return m ? parseInt(m[1], 10) : null;
}


/* ---------------------------------------------------------------- statistik */
function slope(ys) {
  const n = ys.length;
  if (n < 2) return 0;
  let xm = 0, ym = 0;
  for (let i = 0; i < n; i++) { xm += i; ym += ys[i]; }
  xm /= n; ym /= n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xm;
    num += dx * (ys[i] - ym);
    den += dx * dx;
  }
  return den === 0 ? 0 : num / den;
}

function normalize(d, keys) {
  let total = 0;
  for (const k of keys) total += Math.max(d[k] || 0, 0);
  const out = {};
  if (total <= 0) { for (const k of keys) out[k] = 1 / keys.length; return out; }
  for (const k of keys) out[k] = Math.max(d[k] || 0, 0) / total;
  return out;
}

const docTokens = (t) => {
  const toks = tokenize(t.name);
  for (const kw of t.keywords) {
    const tt = tokenize(kw);
    for (let r = 0; r < 3; r++) toks.push(...tt);   // kata kunci 3x lebih dominan
  }
  return toks;
};

/* examsIn: [{ label, text, year }] */
export function analyze(syllabusRaw, examsIn) {
  const topics = parseSyllabus(syllabusRaw);
  if (!examsIn || !examsIn.length) throw new Error("Belum ada berkas soal yang dikirim.");

  const exams = [];
  const warnings = [];
  for (const e of examsIn) {
    const qs = splitQuestions(e.text || "");
    if (!qs.length) { warnings.push(`${e.label}: tidak ada butir soal terdeteksi, berkas dilewati.`); continue; }
    const y = e.year || detectYear(e.label, e.text);
    if (!y) warnings.push(`${e.label}: tahun tidak terdeteksi - tidak dipakai di deret waktu.`);
    exams.push({ year: parseInt(y || 0, 10), label: e.label, questions: qs });
  }
  if (!exams.length) {
    throw new Error("Tidak ada soal terbaca. Pastikan berkas berisi teks asli (bukan hasil scan) dan soal bernomor seperti \"1.\" atau \"1)\".");
  }
  if (exams.length > MAX_EXAMS) { warnings.push(`Hanya ${MAX_EXAMS} berkas pertama yang dianalisis.`); exams.length = MAX_EXAMS; }

  const qTokens = [], qText = [], qMeta = [];
  for (const e of exams) {
    for (const q of e.questions) {
      qTokens.push(expandBilingual(tokenize(q)));
      qText.push(q);
      qMeta.push({ label: e.label, year: e.year, weight: questionWeight(q) });
    }
  }
  const emptyQ = qTokens.filter((t) => !t.length).length;
  if (emptyQ) warnings.push(`${emptyQ} butir soal tanpa kata kunci bermakna (hanya angka/simbol) diabaikan.`);

  const tTokens = topics.map((t) => expandBilingual(docTokens(t)));
  const blank = topics.filter((t, i) => !tTokens[i].length).map((t) => t.name);
  if (blank.length) warnings.push("Bab tanpa kata kunci bermakna: " + blank.slice(0, 5).join(", "));

  const space = new TfidfSpace([...tTokens, ...qTokens], 1);
  const topicMat = space.transform(tTokens);
  const qMat = space.transform(qTokens);
  const sims = qTokens.length ? cosine(qMat, topicMat) : { m: new Float64Array(0), rows: 0, cols: topics.length };

  const perYearWeight = new Map(), perYearCount = new Map();
  const topicTerms = topics.map(() => new Map());
  const seqByFile = new Map();
  const assignments = [];
  let unmatched = 0;

  for (let i = 0; i < qTokens.length; i++) {
    const toks = qTokens[i];
    const { label, year, weight: w } = qMeta[i];
    if (!perYearWeight.has(year)) perYearWeight.set(year, {});
    if (!perYearCount.has(year)) perYearCount.set(year, {});
    let bestJ = -1, best = 0;
    for (let j = 0; j < topics.length; j++) {
      const v = sims.m[i * sims.cols + j];
      if (v > best) { bestJ = j; best = v; }
    }
    if (bestJ < 0 || best < MATCH_THRESHOLD) { unmatched++; continue; }
    const tid = topics[bestJ].id;
    const pw = perYearWeight.get(year);
    const pc = perYearCount.get(year);
    pw[tid] = (pw[tid] || 0) + w;
    pc[tid] = (pc[tid] || 0) + 1;
    if (!seqByFile.has(label)) seqByFile.set(label, []);
    const seq = seqByFile.get(label);
    if (!seq.length || seq[seq.length - 1] !== tid) seq.push(tid);
    for (const tok of toks) if (space.vocab.has(tok)) topicTerms[bestJ].set(tok, (topicTerms[bestJ].get(tok) || 0) + w);
    assignments.push({
      topic_id: tid, topic: topics[bestJ].name, score: Math.round(best * 1000) / 1000,
      weight: w, year, file: label,
      preview: qText[i].replace(/\s+/g, " ").slice(0, 170),
    });
  }
  const totalQ = qTokens.length;

  if (totalQ >= 5 && unmatched / totalQ >= 0.5) {
    const sylText = topics.map((t) => t.name + " " + t.keywords.join(" ")).join(" ").toLowerCase();
    const enMarkers = ["the ", " of ", "and ", "distribution", "random", "function", "variable", "probability", "expectation", "moment"];
    const idMarkers = ["yang ", "dan ", "dengan ", "distribusi", "peubah", "acak", "fungsi", "peluang", "harapan", "nilai"];
    const count = (hay, arr) => arr.filter((m) => hay.includes(m)).length;
    const sylEn = count(sylText, enMarkers), sylId = count(sylText, idMarkers);
    const qt = qText.join(" ").toLowerCase();
    const qEn = count(qt, enMarkers), qId = count(qt, idMarkers);
    if ((sylEn > sylId) !== (qEn > qId)) {
      warnings.push("Silabus dan bank soal tampaknya berbeda bahasa (silabus lebih banyak "
        + (sylEn > sylId ? "Inggris" : "Indonesia") + ", soal lebih banyak "
        + (qEn > qId ? "Inggris" : "Indonesia")
        + "). TF-IDF mencocokkan kata, bukan makna — samakan bahasanya atau tambahkan kata kunci padanan.");
    }
  }
  if (unmatched) {
    warnings.push(`${unmatched} dari ${totalQ} butir soal (${Math.round(100 * unmatched / Math.max(totalQ, 1))}%) tidak mirip bab mana pun dan tidak dihitung. Tambahkan kata kunci teknis pada bab terkait.`);
  }
  if (!assignments.length) {
    throw new Error("Tidak ada soal yang cocok dengan bab silabus. Periksa daftar bab, atau tambahkan kata kunci yang memang muncul di soal.");
  }

  const yearSet = [...perYearWeight.keys()].filter((y) => y > 0).sort((a, b) => a - b);
  const years = yearSet.length ? yearSet : [0];
  const latest = Math.max(...years);
  const ids = topics.map((t) => t.id);

  const shares = {};
  for (const tid of ids) shares[tid] = [];
  for (const y of years) {
    const bucket = perYearWeight.get(y) || {};
    const tot = Object.values(bucket).reduce((a, b) => a + b, 0);
    for (const tid of ids) shares[tid].push(tot ? (bucket[tid] || 0) / tot : 0);
  }

  const trans = {};
  for (const tid of ids) trans[tid] = {};
  for (const seq of seqByFile.values()) {
    const uniq = [...new Set(seq)];
    for (let i = 0; i + 1 < uniq.length; i++) {
      const a = uniq[i], b = uniq[i + 1];
      trans[a][b] = (trans[a][b] || 0) + 1;
    }
  }
  const yearTop = {};
  for (const y of years) {
    const bucket = perYearWeight.get(y) || {};
    const ent = Object.entries(bucket);
    if (ent.length) yearTop[y] = ent.sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0]);
  }
  const sortedYears = Object.keys(yearTop).map(Number).sort((a, b) => a - b);
  for (let i = 0; i + 1 < sortedYears.length; i++) {
    for (const prev of yearTop[sortedYears[i]]) {
      for (const nxt of yearTop[sortedYears[i + 1]]) {
        trans[prev][nxt] = (trans[prev][nxt] || 0) + 0.5;
      }
    }
  }

  const markov = {};
  for (const tid of ids) markov[tid] = 0;
  const lastBucket = sortedYears.length ? (perYearWeight.get(sortedYears[sortedYears.length - 1]) || {}) : {};
  const lastTot = Object.values(lastBucket).reduce((a, b) => a + b, 0);
  if (lastTot) {
    for (const tid of ids) {
      const p = (lastBucket[tid] || 0) / lastTot;
      markov[tid] += PERSISTENCE * p;
      const outs = trans[tid] || {};
      const outTot = Object.values(outs).reduce((a, b) => a + b, 0);
      if (outTot) for (const [nxt, c] of Object.entries(outs)) markov[nxt] += (1 - PERSISTENCE) * p * (c / outTot);
    }
  }
  const markovN = normalize(markov, ids);

  const histRaw = {};
  for (const tid of ids) {
    let acc = 0;
    years.forEach((y, i) => { acc += shares[tid][i] * Math.pow(RECENCY_DECAY, Math.max(latest - y, 0)); });
    histRaw[tid] = acc;
  }
  const histN = normalize(histRaw, ids);
  const k = ids.length;
  const hist = {};
  for (const tid of ids) hist[tid] = (histN[tid] + ALPHA / k) / (1 + ALPHA);

  const trendRaw = {}, slopes = {};
  for (const tid of ids) {
    const s = shares[tid];
    const sl = s.length >= 2 ? slope(s) : 0;
    slopes[tid] = sl;
    trendRaw[tid] = Math.max((s.length ? s[s.length - 1] : 0) + sl * 0.7, 0);
  }
  const trend = normalize(trendRaw, ids);

  const combined = {};
  for (const tid of ids) combined[tid] = 0.46 * markovN[tid] + 0.34 * hist[tid] + 0.20 * trend[tid];
  const final = normalize(combined, ids);

  const knownYears = years.filter((y) => y > 0);
  const results = topics.map((t, j) => {
    const tid = t.id;
    const appeared = years.filter((y) => y > 0 && (perYearWeight.get(y) || {})[tid] > 0);
    const lastSeen = appeared.length ? Math.max(...appeared) : null;
    const terms = [...topicTerms[j].entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const sl = slopes[tid], p = final[tid];
    const signal = p >= 0.12 && sl > 0.02 ? "hot" : sl > 0.02 ? "rising" : sl < -0.02 ? "cooling" : "stable";
    return {
      id: tid, name: t.name, keywords: t.keywords.slice(0, 8),
      probability: Math.round(p * 10000) / 10000,
      share_last_exam: Math.round((shares[tid].length ? shares[tid][shares[tid].length - 1] : 0) * 10000) / 10000,
      share_series: shares[tid].map((v) => Math.round(v * 10000) / 10000),
      trend: Math.round(sl * 10000) / 10000,
      support_years: appeared.length,
      coverage: knownYears.length ? Math.round((appeared.length / knownYears.length) * 1000) / 1000 : 0,
      appeared_in: appeared, last_seen: lastSeen,
      gap_years: lastSeen ? latest - lastSeen : null,
      questions_total: years.reduce((acc, y) => acc + ((perYearCount.get(y) || {})[tid] || 0), 0),
      evidence_terms: terms.map(([term, w]) => ({ term, weight: Math.round(w * 10) / 10 })),
      signal,
    };
  });

  results.sort((a, b) => (b.probability - a.probability) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  results.forEach((r, i) => {
    r.rank = i + 1;
    r.priority = i < 3 ? "Wajib" : i < 6 ? "Prioritas" : r.probability > 0.02 ? "Pelengkap" : "Rendah";
  });

  const nFiles = new Set(exams.map((e) => e.label)).size;
  const avgQ = assignments.length / Math.max(nFiles, 1);
  const uncovered = results.filter((r) => r.probability <= 0.02).slice(0, 8).map((r) => r.name);

  const globalTerms = new Map();
  for (const r of results) for (const e of r.evidence_terms) globalTerms.set(e.term, (globalTerms.get(e.term) || 0) + e.weight);
  const topTerms = [...globalTerms.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

  return {
    meta: {
      topics: topics.length, exams: nFiles,
      questions_detected: totalQ, questions_matched: assignments.length,
      match_rate: Math.round((assignments.length / Math.max(totalQ, 1)) * 1000) / 1000,
      years: years.filter((y) => y > 0),
      avg_questions_per_exam: Math.round(avgQ * 10) / 10,
      engine: "tfidf-cosine + markov-1 + linear-trend (browser, tanpa LLM)",
      weights: { markov: 0.46, historical: 0.34, trend: 0.20 },
      params: { match_threshold: MATCH_THRESHOLD, recency_decay: RECENCY_DECAY, persistence: PERSISTENCE, dirichlet_alpha: ALPHA },
    },
    topics: results,
    matrix: {
      years,
      rows: results.map((r) => ({ id: r.id, name: r.name, values: r.share_series })),
      counts: results.map((r) => ({
        id: r.id, name: r.name,
        values: years.map((y) => (perYearCount.get(y) || {})[r.id] || 0),
      })),
    },
    markov: {
      topics: topics.map((t) => ({ id: t.id, name: t.name })),
      transitions: ids.flatMap((a) => {
        const outs = Object.entries(trans[a]).sort((x, y) => y[1] - x[1]).slice(0, 3);
        const tot = Object.values(trans[a]).reduce((x, y) => x + y, 0) || 1e-9;
        return outs.map(([b, c]) => ({ from: a, to: b, prob: Math.round((c / tot) * 1000) / 1000 }));
      }),
      persistence: PERSISTENCE,
    },
    assignments: assignments.slice().sort((a, b) => (a.year - b.year) || (b.score - a.score)).slice(0, 400),
    top_terms: topTerms.map(([term, w]) => ({ term, weight: Math.round(w * 10) / 10 })),
    exams: exams.map((e) => ({ file: e.label, year: e.year, questions: e.questions.length })),
    warnings, uncovered_topics: uncovered,
    study_plan: studyPlan(results, avgQ),
  };
}

function studyPlan(results, avgQ) {
  const top = results.filter((r) => r.rank <= 6);
  const total = top.reduce((a, r) => a + r.probability, 0) || 1;
  return {
    hours_budget: 20,
    blocks: top.map((r) => ({
      topic: r.name,
      share_of_study_time: Math.round((r.probability / total) * 1000) / 1000,
      expected_questions: Math.round(r.probability * avgQ * 10) / 10,
      reason: `${Math.round(r.probability * 100)}% peluang muncul - tren `
        + (r.trend > 0.005 ? "naik" : r.trend < -0.005 ? "turun" : "stabil")
        + ` - hadir di ${r.support_years} ujian`,
    })),
    note: "Alokasi jam = porsi peluang topik x 20 jam. Sesuaikan dengan bobot resmi soal dosen.",
  };
}
