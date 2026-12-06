/* Tes regresi mesin, dijalankan: node test.mjs */
import { analyze, splitQuestions, parseSyllabus, tokenize, questionWeight, detectYear } from "./engine.js";
import fs from "node:fs";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? "  <-- " + extra : "")); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("\n1. Pemecah soal");
const exam = `# UTS 2023
Halaman 1 dari 2

1. Hitunglah fungsi pembangkit momen dari distribusi Poisson. (20 poin)
2. Tentukan distribusi marjinal dari distribusi bersama berikut. (25 poin)
3. Jelaskan kekonvergenan barisan peubah acak. (20 poin)
Halaman 2 dari 2
4. Diketahui X binomial dengan n = 10. Tentukan nilai harapan. (20 poin)
5. Tentukan fungsi kepadatan peluang distribusi eksponensial. (15 poin)`;
const qs = splitQuestions(exam);
ok("5 soal terdeteksi", qs.length === 5, "dapat " + qs.length);
ok("header halaman dibuang", !qs.join(" ").includes("Halaman 1"));
ok("nomor soal dibuang di awal", !/^\d\./.test(qs[0]), qs[0].slice(0, 20));
ok("poin terbaca", questionWeight(qs[0]) === 20, String(questionWeight(qs[0])));
ok("tahun dari nama berkas", detectYear("UTS-Statmat-2023.txt") === 2023);
ok("tahun dari isi", detectYear("soal.txt", "Tahun 2021/2022") === 2022);

console.log("\n2. Parser silabus");
const topics = parseSyllabus("Bab 1: Distribusi Bersama | bersama, marjinal\n2. Kekonvergenan; deret, limit");
ok("2 bab", topics.length === 2, "dapat " + topics.length);
ok("awalan 'Bab 1:' dibuang", topics[0].name === "Distribusi Bersama", topics[0].name);
ok("kata kunci terbaca", eq(topics[0].keywords, ["bersama", "marjinal"]));
ok("pemisah ; juga jalan", eq(topics[1].keywords, ["deret", "limit"]));
try { parseSyllabus(""); ok("silabus kosong ditolak", false); }
catch { ok("silabus kosong ditolak", true); }
try { parseSyllabus('{"topics":[{"name":"A","kata_kunci":["x"]}]}'); ok("JSON diterima", true); }
catch (e) { ok("JSON diterima", false, e.message); }

console.log("\n3. Tokenizer");
const t = tokenize("Tentukanlah fungsi pembangkit momen dari distribusi Poisson!");
ok("kata perintah dibuang", !t.includes("tentukanlah") && !t.includes("tentukan"));
ok("kata isi bertahan", t.includes("pembangk") || t.includes("pembangkit"), t.join(","));
ok("stopword dibuang", !t.includes("dari"));
ok("imbuhan -nya dipangkas", tokenize("nilainya").every(x => x !== "nilainya"));

console.log("\n4. Analisis penuh (3 ujian)");
const samples = JSON.parse(fs.readFileSync("samples.json", "utf8"));
const syl = `Distribusi Bersama | distribusi bersama, marjinal, bersyarat
Fungsi Pembangkit Momen | pembangkit momen, mgf
Nilai Harapan Bersyarat | harapan bersyarat
Peubah Acak Diskrit | diskrit, binomial, poisson
Distribusi Kontinu | kontinu, kepadatan peluang, kumulatif
Kekonvergenan | kekonvergenan, deret, konvergen`;
const r = analyze(syl, Object.entries(samples).map(([label, text]) => ({ label, text })));
const sum = r.topics.reduce((a, x) => a + x.probability, 0);
ok("Σ peluang = 1", Math.abs(sum - 1) < 1e-9, String(sum));
ok("semua soal terpetakan", r.meta.questions_matched === 15, String(r.meta.questions_matched));
ok("peluang menurun", r.topics.every((x, i, arr) => i === 0 || arr[i-1].probability >= x.probability));
ok("peringkat 1..n", eq(r.topics.map(x => x.rank), r.topics.map((_, i) => i + 1)));
ok("tahun terurut", eq(r.meta.years, [2022, 2023, 2024]));
ok("matriks 6x3", r.matrix.rows.length === 6 && r.matrix.rows[0].values.length === 3);
ok("kolom tahun berjumlah 100%", [0,1,2].every(j =>
  Math.abs(r.matrix.rows.reduce((a, row) => a + row.values[j], 0) - 1) < 1e-9));
ok("rencana belajar terisi", r.study_plan.blocks.length > 0);
ok("audit punya preview", r.assignments.every(a => a.preview.length > 0));
ok("atas = MGF", r.topics[0].name === "Fungsi Pembangkit Momen", r.topics[0].name);

console.log("\n5. Kasus batas");
try { analyze(syl, []); ok("tanpa berkas ditolak", false); } catch { ok("tanpa berkas ditolak", true); }
try { analyze(syl, [{ label: "a.txt", text: "zzz qqq" }]); ok("soal tak cocok ditolak", false); }
catch (e) { ok("soal tak cocok ditolak", true); }
const satu = analyze(syl, [{ label: "UTS-2020.txt", text: samples["UTS-Statmat-2022.txt"] }]);
ok("1 berkas tetap jalan", satu.topics.length === 6 && satu.meta.years.length === 1);

console.log("\n" + (fail === 0 ? `SELESAI: ${pass} lulus, 0 gagal` : `GAGAL: ${pass} lulus, ${fail} gagal`));
process.exit(fail === 0 ? 0 : 1);
