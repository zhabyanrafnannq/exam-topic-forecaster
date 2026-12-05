"use client";

import { Fragment, useMemo, useState } from "react";
import type { AnalyzeResult, TopicResult } from "@/lib/types";

// Sinyal dari backend memakai nama mesin; UI menampilkan istilah Indonesia.
const SIGNAL_LABEL: Record<string, string> = {
  hot: "Panaskan",
  rising: "Naik",
  cooling: "Turun",
  stable: "Stabil",
};

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

const SAMPLE_SYLLABUS = `Peubah Acak Diskrit | distribusi binomial, distribusi poisson, fungsi massa peluang
Fungsi Pembangkit Momen | momen, nilai harapan, ragam
Distribusi Kontinu | fungsi kepadatan peluang, distribusi kumulatif, distribusi normal
Distribusi Bersama | distribusi marginal, distribusi bersyarat, peubah acak ganda
Nilai Harapan Bersyarat | nilai harapan, linearitas, kovariansi
Kekonvergenan | konvergen dalam peluang, hukum bilangan besar`;

async function loadDemo(): Promise<{ syllabus: string; files: File[] }> {
  const names = ["UTS-Statmat-2022.txt", "UTS-Statmat-2023.txt", "UTS-Statmat-2024.txt"];
  const files = await Promise.all(
    names.map(async (n) => {
      const res = await fetch(`/samples/${n}`);
      if (!res.ok) throw new Error(`Gagal memuat contoh ${n}`);
      return new File([await res.blob()], n, { type: "text/plain" });
    }),
  );
  return { syllabus: SAMPLE_SYLLABUS, files };
}

function pct(v: number) {
  return `${Math.round(v * 100)}%`;
}

// Ramp perseptual (gelap-ungu -> teal -> kuning) + teks otomatis kontras.
const RAMP: [number, number, number][] = [
  [24, 33, 57],
  [30, 64, 122],
  [24, 132, 148],
  [86, 196, 160],
  [243, 231, 110],
  [253, 244, 176],
];

function rampAt(t: number): [number, number, number] {
  const c = Math.min(Math.max(t, 0), 1) * (RAMP.length - 1);
  const i = Math.floor(c);
  const f = c - i;
  const a = RAMP[i];
  const b = RAMP[Math.min(i + 1, RAMP.length - 1)];
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

function heatCell(v: number, max: number) {
  const safeMax = max > 0 ? max : 1;
  // akar kuadrat supaya nilai kecil (5-15%) tetap terlihat bedanya
  const t = Math.sqrt(Math.min(Math.max(v, 0), safeMax) / safeMax);
  const [r, g, b] = rampAt(t);
  // luminance relatif -> pilih teks gelap atau terang
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return {
    background: `rgb(${r},${g},${b})`,
    color: lum > 0.55 ? "#08111f" : "#e8edf7",
    border: v <= 0 ? "1px solid rgba(148,163,184,.14)" : "1px solid rgba(255,255,255,.06)",
  };
}

export default function Home() {
  const [syllabus, setSyllabus] = useState("");
  const [syllabusFile, setSyllabusFile] = useState<File | null>(null);
  const [rpsBusy, setRpsBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [years, setYears] = useState("");
  const [over, setOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [openTopic, setOpenTopic] = useState<string | null>(null);

  const hasSyllabus = syllabus.trim().length > 0 || syllabusFile !== null;
  const canSubmit = hasSyllabus && files.length > 0 && !loading;

  const maxShare = useMemo(() => {
    if (!result) return 1;
    return Math.max(...result.matrix.rows.flatMap((r) => r.values), 0.001);
  }, [result]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    setFiles((prev) => {
      const merged = [...prev];
      for (const f of incoming) {
        if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
      }
      return merged.slice(0, 15);
    });
    setError(null);
  }

  async function fillDemo() {
    try {
      const demo = await loadDemo();
      setSyllabus(demo.syllabus);
      setFiles(demo.files);
      setYears("");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat data contoh");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("syllabus", syllabus);
      if (syllabusFile) fd.append("syllabus_file", syllabusFile);
      fd.append("years", years);
      for (const f of files) fd.append("files", f);
      const res = await fetch(`${API}/api/analyze`, { method: "POST", body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          (data && typeof data.detail === "string" && data.detail) ||
            `Server membalas ${res.status}. Cek apakah backend aktif di ${API}.`,
        );
      }
      setResult(data as AnalyzeResult);
      window.setTimeout(() => {
        document.getElementById("hasil")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      setError(
        err instanceof TypeError && API.includes("127.0.0.1")
          ? `Backend belum dikonfigurasi. Halaman ini berjalan di ${typeof window !== "undefined" ? window.location.origin : "produksi"}, tetapi API masih menunjuk ke ${API}. Isi environment variable NEXT_PUBLIC_API_URL dengan URL backend publik, lalu deploy ulang.`
          : err instanceof TypeError
            ? `Tidak bisa menghubungi backend di ${API}.`
            : err instanceof Error
              ? err.message
              : "Terjadi kesalahan tak terduga.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <header className="hero">
        <span className="badge">Text Mining · Probabilitas</span>
        <h1>Prediksi bab soal UTS/UAS dari bank soal himpunan</h1>
        <p className="lede">
          Unggah soal tahun-tahun sebelumnya beserta silabus/RPS. Sistem memetakan setiap butir soal ke bab,
          menghitung bobot kemunculan, lalu memperkirakan bab mana yang paling berpeluang keluar tahun ini —
          tanpa LLM, hasilnya bisa dihitung ulang dan diaudit.
        </p>
        <div className="hero-grid">
          <span className="pill">TF-IDF + cosine similarity</span>
          <span className="pill">Markov orde-1</span>
          <span className="pill">Dirichlet smoothing</span>
          <span className="pill">Trend linear</span>
        </div>
      </header>

      <form onSubmit={submit}>
        <div className="grid-2">
          <section className="panel">
            <h2>1. Silabus / RPS</h2>
            <p className="hint">
              Satu bab per baris. Format <code>Nama Bab | kata kunci, kata kunci</code> memberi hasil paling akurat.
            </p>
            <label className="field" htmlFor="syllabus">
              Daftar bab
            </label>
            <textarea
              id="syllabus"
              rows={12}
              value={syllabus}
              onChange={(e) => setSyllabus(e.target.value)}
              placeholder={"Integral Lipat | integral ganda, jacobian, daerah integrasi\nDeret Fourier | koefisien fourier, periode, konvergensi"}
              spellCheck={false}
            />
            <div className="rpsrow">
              <label className="ghost filebtn" htmlFor="syllabus-file">
                {rpsBusy ? "Membaca RPS…" : "Unggah RPS (.docx/.pdf/.txt)"}
              </label>
              <input
                id="syllabus-file"
                type="file"
                accept=".docx,.pdf,.txt,.md,.csv"
                style={{ display: "none" }}
                onChange={(e) => setSyllabusFile(e.target.files?.[0] ?? null)}
              />
              {syllabusFile && (
                <span className="rpsname" title={syllabusFile.name}>
                  {syllabusFile.name}
                  <button type="button" className="iconbtn" aria-label="Hapus berkas RPS"
                          onClick={() => setSyllabusFile(null)}>×</button>
                </span>
              )}
            </div>
            <p className="hint small">
              Punya RPS asli? Unggah berkasnya — kolom <strong>Bahan Kajian</strong> dibaca otomatis.
              Teks di atas dipakai lebih dulu bila diisi.
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="button" className="ghost" onClick={fillDemo}>
                Isi contoh (Statmat)
              </button>
              <button type="button" className="ghost" onClick={() => { setSyllabus(""); setSyllabusFile(null); setFiles([]); setYears(""); setResult(null); setError(null); }}>
                Reset
              </button>
            </div>
          </section>

          <section className="panel">
            <h2>2. Bank soal</h2>
            <p className="hint">PDF (teks asli), DOCX, atau TXT. Maks 15 berkas, 6 MB per berkas.</p>

            <div
              className={`dropzone${over ? " over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
              onClick={() => document.getElementById("file-input")?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") document.getElementById("file-input")?.click(); }}
            >
              <strong>Tarik berkas ke sini</strong>
              atau klik untuk memilih
            </div>
            <input
              id="file-input"
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,.csv"
              className="sr"
              onChange={(e) => { addFiles(e.target.files); e.currentTarget.value = ""; }}
            />

            <ul className="filelist">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  <span className="name" title={f.name}>{f.name}</span>
                  <span className="meta">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={`Hapus ${f.name}`}
                    onClick={() => setFiles((p) => p.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>

            <div style={{ marginTop: 16 }}>
              <label className="field" htmlFor="years">
                Tahun tiap berkas (opsional, urut sesuai daftar)
              </label>
              <input
                id="years"
                type="text"
                value={years}
                onChange={(e) => setYears(e.target.value)}
                placeholder="2021, 2022, 2023"
                inputMode="numeric"
              />
              <p className="hint" style={{ marginTop: 6 }}>
                Kosongkan bila tahun sudah ada di nama berkas (mis. <code>UTS-2022.pdf</code>).
              </p>
            </div>

            <button type="submit" className="primary" disabled={!canSubmit}>
              {loading ? <><span className="spinner" />Menganalisis…</> : `Analisis ${files.length || ""} berkas`}
            </button>

            {error && (
              <div className="error" role="alert">
                <strong>{error}</strong>
                <ul>
                  <li>
                    Jalankan backend: <code>uvicorn app.main:app --port 8000</code> di folder <code>backend</code>,
                    atau set <code>NEXT_PUBLIC_API_URL</code> ke alamat backend yang aktif.
                  </li>
                  <li>PDF hasil scan tidak punya lapisan teks — ekspor ulang dari Word, atau simpan sebagai .txt.</li>
                </ul>
              </div>
            )}
          </section>
        </div>
      </form>

      {result && <Results result={result} maxShare={maxShare} openTopic={openTopic} setOpenTopic={setOpenTopic} />}

      <footer>
        Hasil bersifat statistik, bukan jaminan. Selalu cek kisi-kisi resmi dosen.
        Mesin: <code>{result?.meta.engine ?? "tfidf-cosine + markov-1 + linear-trend"}</code>
      </footer>
    </main>
  );
}

function Results({
  result,
  maxShare,
  openTopic,
  setOpenTopic,
}: {
  result: AnalyzeResult;
  maxShare: number;
  openTopic: string | null;
  setOpenTopic: (v: string | null) => void;
}) {
  const { meta, topics, matrix, study_plan, warnings, uncovered_topics, top_terms, assignments } = result;
  const top = topics.slice(0, 8);

  return (
    <div className="results" id="hasil">
      <div className="kpis">
        <div className="kpi">
          <div className="label">Soal dipetakan</div>
          <div className="value">{meta.questions_matched}<small> / {meta.questions_detected}</small></div>
        </div>
        <div className="kpi">
          <div className="label">Ujian dianalisis</div>
          <div className="value">{meta.exams}</div>
        </div>
        <div className="kpi">
          <div className="label">Bab terdeteksi</div>
          <div className="value">{meta.topics}</div>
        </div>
        <div className="kpi">
          <div className="label">Cakupan pencocokan</div>
          <div className="value">{pct(meta.match_rate)}</div>
        </div>
      </div>

      {warnings.length > 0 && (
        <section className="panel">
          <h2>Catatan kualitas data</h2>
          <ul className="warnlist">
            {warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Peringkat peluang tiap bab</h2>
        <p className="hint">
          Gabungan Markov ({(meta.weights.markov * 100).toFixed(0)}%), historis berbobot recency
          ({(meta.weights.historical * 100).toFixed(0)}%), dan tren linear ({(meta.weights.trend * 100).toFixed(0)}%).
          Porsi seluruh bab berjumlah 100%.
        </p>
        <div className="tblwrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>Bab</th>
              <th style={{ width: "30%" }}>Peluang</th>
              <th>Tren</th>
              <th>Hadir</th>
              <th>Terakhir</th>
              <th>Sinyal</th>
            </tr>
          </thead>
          <tbody>
            {topics.map((t) => {
              const isOpen = openTopic === t.id;
              return (
                <Fragment key={t.id}>
                  <tr onClick={() => setOpenTopic(isOpen ? null : t.id)} style={{ cursor: "pointer" }}>
                    <td>{t.rank}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{t.name}</div>
                      <div className={`prio ${t.priority}`}>{t.priority}</div>
                    </td>
                    <td>
                      <div className="topicline">
                        <div className={`bar${t.probability >= 0.12 ? " warm" : ""}`}>
                          <span style={{ width: `${Math.max(t.probability * 100, 2)}%` }} />
                        </div>
                        <strong style={{ minWidth: 44, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {pct(t.probability)}
                        </strong>
                      </div>
                    </td>
                    <td style={{ color: t.trend > 0.005 ? "var(--accent-2)" : t.trend < -0.005 ? "var(--danger)" : "var(--muted)" }}>
                      {t.trend > 0.005 ? "↑" : t.trend < -0.005 ? "↓" : "→"} {Math.abs(t.trend).toFixed(2)}
                    </td>
                    <td>{t.support_years}×</td>
                    <td>{t.last_seen ?? "—"}</td>
                    <td><span className={`tag ${t.signal}`}>{SIGNAL_LABEL[t.signal] ?? t.signal}</span></td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={7} style={{ background: "var(--surface-2)" }}>
                        <TopicDetail topic={t} years={matrix.years} all={topics} assignments={assignments.filter(a => a.topic_id === t.id)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        </div>
        <p className="scrollhint">← geser tabel ke samping untuk melihat semua kolom</p>
        <p className="note" style={{ marginTop: 10 }}>Klik baris untuk melihat kata kunci pemicu dan soal yang dipetakan.</p>
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>Matriks porsi bab per tahun</h2>
          <p className="hint">Warna = porsi kemunculan di ujian tahun tersebut.</p>
          <div className="tblwrap">
          <table className="heat">
            <thead>
              <tr>
                <th className="rowh">Bab</th>
                {matrix.years.map((y) => <th key={y}>{y || "—"}</th>)}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.filter((r) => r.values.some((v) => v > 0)).slice(0, 10).map((r) => (
                <tr key={r.id}>
                  <th className="rowh" title={r.name}>{r.name}</th>
                  {r.values.map((v, i) => {
                    const st = heatCell(v, maxShare);
                    return (
                      <td key={i} className={v > 0 ? undefined : "empty"} style={{ ...st, fontWeight: v > 0 ? 700 : 400 }}>
                        {v > 0 ? `${Math.round(v * 100)}` : "–"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <p className="scrollhint">← geser matriks ke samping bila tahun banyak</p>
          <div className="legend">
            <span className="legend-label">0%</span>
            <span className="legend-bar" />
            <span className="legend-label">{Math.round(maxShare * 100)}%</span>
            <span className="legend-note">porsi soal pada ujian tahun itu · “–” = tidak muncul</span>
          </div>
        </section>

        <section className="panel">
          <h2>Rencana belajar (20 jam)</h2>
          <p className="hint">{study_plan.note}</p>
          <div className="plan">
            {study_plan.blocks.map((b) => (
              <div className="planrow" key={b.topic}>
                <div>
                  <div className="t">{b.topic}</div>
                  <div className="r">{b.reason}</div>
                </div>
                <div className="h">{(b.share_of_study_time * study_plan.hours_budget).toFixed(1)} jam</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel">
          <h2>Kata kunci dominan</h2>
          <p className="hint">Frekuensi kata tertimbang bobot soal setelah stopword & stemming ringan.</p>
          <div className="terms">
            {top_terms.map((t) => (
              <span className="term" key={t.term}>{t.term} · {t.weight}</span>
            ))}
          </div>
          {uncovered_topics.length > 0 && (
            <>
              <h2 style={{ marginTop: 22 }}>Bab dengan bukti lemah</h2>
              <p className="hint">Tidak/belum pernah terpetakan — jangan diabaikan, hanya prioritaskan paling akhir.</p>
              <div className="terms">
                {uncovered_topics.map((n) => <span className="term" key={n}>{n}</span>)}
              </div>
            </>
          )}
        </section>

        <section className="panel">
          <h2>Berkas & butir soal</h2>
          <div className="tblwrap">
          <table className="tbl">
            <thead><tr><th>Berkas</th><th>Tahun</th><th>Butir</th></tr></thead>
            <tbody>
              {result.exams.map((e) => (
                <tr key={e.file}>
                  <td style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={e.file}>{e.file}</td>
                  <td>{e.year || "—"}</td>
                  <td>{e.questions}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <details className="tech" style={{ marginTop: 14 }}>
            <summary>Parameter & bobot mesin</summary>
            <pre>{JSON.stringify({ weights: meta.weights, params: meta.params, years: meta.years }, null, 2)}</pre>
          </details>
        </section>
      </div>
    </div>
  );
}

function TopicDetail({
  topic,
  years,
  all,
  assignments,
}: {
  topic: TopicResult;
  years: number[];
  all: TopicResult[];
  assignments: AnalyzeResult["assignments"];
}) {
  return (
    <div style={{ padding: "6px 2px 10px" }}>
      <div className="detailgrid">
        <div>
          <div className="label" style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em" }}>
            Kata kunci pemicu
          </div>
          <div className="terms" style={{ marginTop: 6 }}>
            {(topic.evidence_terms.length ? topic.evidence_terms.map((e) => e.term) : topic.keywords).map((k) => (
              <span className="term" key={k}>{k}</span>
            ))}
          </div>
          <div className="label" style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em", marginTop: 12 }}>
            Seri porsi
          </div>
          <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, marginTop: 4, color: "var(--muted)" }}>
            {years.map((y, i) => `${y || "—"}: ${Math.round((topic.share_series[i] ?? 0) * 100)}%`).join("  ·  ")}
          </div>
          <div className="note" style={{ marginTop: 8 }}>
            Skor tertinggi: {Math.max(...all.map((t) => t.probability)).toFixed(3)} · posisi {topic.rank}
          </div>
        </div>
        <div>
          <div className="label" style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".08em" }}>
            Soal terpetakan ({assignments.length})
          </div>
          <ul style={{ margin: "6px 0 0", paddingLeft: 16, fontSize: 12, color: "var(--muted)", maxHeight: 150, overflowY: "auto" }}>
            {assignments.slice(0, 8).map((a, i) => (
              <li key={i} style={{ marginBottom: 5 }}>
                <span style={{ color: "var(--text)" }}>{a.year || "—"}</span> · skor {a.score} · {a.preview}
              </li>
            ))}
            {assignments.length === 0 && <li>Belum ada soal yang cocok.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
