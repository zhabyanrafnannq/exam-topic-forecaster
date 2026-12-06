# Exam Topic Forecaster

**Prediksi bab soal UTS/UAS dari bank soal himpunan.** Unggah kumpulan soal tahun lalu + silabus/RPS,
sistem memetakan setiap butir soal ke bab, menghitung bobot kemunculan per tahun, lalu memperkirakan
bab mana yang paling berpeluang keluar di ujian berikutnya.

Text mining klasik (TF-IDF + cosine similarity, Markov orde-1, Dirichlet smoothing, tren linear) —
tanpa LLM, tanpa GPU, hasilnya bisa dihitung ulang dan diaudit.

---

## Arsitektur

```
┌────────────────────────┐        multipart/form-data        ┌─────────────────────────┐
│  Next.js 15 (Vercel)   │  ───────────────────────────────▶  │  FastAPI (Render)       │
│  app/page.tsx          │  POST /api/analyze                 │  app/main.py            │
│  - form unggah         │  ◀───────────────────────────────  │  app/engine.py          │
│  - tabel peringkat     │        JSON hasil analisis         │  app/core/text.py       │
│  - heatmap + rencana   │                                    │  app/core/tfidf.py      │
└────────────────────────┘                                    └─────────────────────────┘
```

Pipeline di backend:

1. **Ekstraksi teks** — `pypdf` (PDF), `python-docx` (DOCX), decode multi-encoding (TXT/MD/CSV).
   PDF hasil scan ditolak dengan pesan jelas (tidak ada teks).
2. **Pembersihan & pemecahan soal** — buang header/footer berjalan, deteksi nomor soal
   (`1.`, `1)`) dengan validasi urutan, fallback ke pemisahan paragraf.
3. **Normalisasi bahasa** — lowercase, strip aksen, stopword Indonesia (129 kata pengisi naskah
   ujian), stemming ringan satu-awalan. Tidak butuh Sastrawi. Istilah akademik dilindungi daftar
   `_KEEP` supaya tidak rusak — tanpa itu `distribusi` menjadi `stribusi`, `diskrit` menjadi
   `skrit`, dan `peubah` bertabrakan dengan `perubahan`.
4. **TF-IDF sendiri** (`app/core/tfidf.py`, numpy saja) — vektor bab & vektor soal,
   dinormalisasi L2, cosine similarity.
5. **Pemetaan** — tiap soal ke bab berskor tertinggi; di bawah ambang 0.06 dihitung *unmatched*
   dan dilaporkan ke pengguna (tidak disembunyikan).
6. **Peramalan** — gabungan tiga sinyal:
   - **Markov orde-1** (0.46): suksesi bab di dalam satu ujian + suksesi antar tahun,
     dengan peluang *persistence* 0.35 (bab yang sama bertahan).
   - **Historis recency-weighted** (0.34): porsi bab per tahun, dikali `0.85^(tahun terakhir - tahun)`,
     lalu Dirichlet smoothing `α=0.6` supaya bab yang belum pernah keluar tidak dinolkan.
   - **Tren linear** (0.20): kemiringan regresi porsi bab terhadap tahun, diekstrapolasi satu langkah.
7. **Normalisasi akhir** — total peluang seluruh bab selalu 100%.

## Struktur repo

```
exam-topic-forecaster/
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI: POST /api/analyze, GET /health
│   │   ├── engine.py         # orkestrasi analisis + peramalan
│   │   ├── core/text.py      # ekstraksi berkas, tokenisasi, pemecahan soal
│   │   ├── core/syllabus.py  # pembaca RPS: kolom Bahan Kajian dari tabel Word
│   │   ├── core/glossary.py  # glosarium istilah ID <-> EN
│   │   ├── core/tfidf.py     # TF-IDF + cosine (numpy)
│   │   └── smoke.py          # uji cepat tanpa server
│   ├── tests/test_api.py     # 13 uji API (jalankan tanpa pytest)
│   ├── samples/              # 5 berkas contoh (.txt, .docx, .pdf)
│   └── requirements.txt
├── frontend/
│   ├── app/page.tsx          # UI satu halaman
│   ├── app/globals.css
│   ├── lib/types.ts
│   ├── public/samples/       # contoh yang dipakai tombol "Isi contoh"
│   └── scripts/              # skrip verifikasi UI headless (CDP)
├── render.yaml               # blueprint backend Render
└── frontend/vercel.json
```

## Menjalankan lokal

**Backend** (butuh Python 3.12):

```bash
cd backend
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -r requirements.txt   # Windows
# uv pip install --python .venv/bin/python -r requirements.txt          # Linux/macOS
.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

Cek cepat: <http://127.0.0.1:8000/health> · dokumentasi interaktif: <http://127.0.0.1:8000/docs>

**Frontend** (butuh Node 20+):

```bash
cd frontend
npm install
npm run dev          # dev server di http://localhost:3000
```

Frontend memanggil `http://127.0.0.1:8000` secara default. Untuk menunjuk backend lain:

```bash
# frontend/.env.local
NEXT_PUBLIC_API_URL=https://nama-service.onrender.com
```

## Format masukan

**Silabus** — dua cara, pilih salah satu:

1. **Unggah berkas RPS asli** (`.docx`, `.pdf`, `.txt`). Sistem membaca kolom
   **Bahan Kajian** / **Materi Pembelajaran** / **Pokok Bahasan** dari tabel RPS kampus dan
   mengambil nama babnya otomatis. Baris administratif (Pertemuan, Bobot Nilai, KPB/KPM/KPT,
   Midterm, Final exam) dibuang.
2. **Tempel manual** — satu bab per baris; kata kunci setelah `|` sangat disarankan:

```
Integral Lipat | integral ganda, jacobian, daerah integrasi, transformasi koordinat
Deret Fourier | koefisien fourier, periode, deret sinus, konvergensi
Transformasi Laplace | transformasi balik, fungsi tangga, konvolusi
```

Format yang juga diterima: `Nama Bab; kata kunci, kata kunci`, `Nama Bab, kata kunci, kata kunci`,
atau JSON `{"topics": [{"nama": "...", "kata_kunci": "..."}]}`.

**RPS berbahasa Inggris, soal berbahasa Indonesia?** Sudah ditangani. Glosarium dwibahasa
(`app/core/glossary.py`, ~70 pasangan istilah statistika) memperluas token sebelum TF-IDF, jadi
`Moment generating function` di RPS tetap cocok dengan `fungsi pembangkit momen` di soal.
Diuji pada RPS Statistika Matematika I UNNES yang seluruhnya berbahasa Inggris: cakupan
pencocokan naik dari 2/15 menjadi 15/15.

**Bank soal** — PDF (teks asli), DOCX, TXT. Soal harus bernomor:

```
1. Hitunglah ... (25 poin)
2. Tentukan ... (25 poin)
```

Bobot dari penanda `(25 poin)` / `(25%)` otomatis dipakai menimbang soal.

Kalau nama berkas memuat tahun (`UTS-2023.pdf`), tahun terdeteksi otomatis. Bisa juga diisi manual
di kolom "Tahun tiap berkas", dipisah koma sesuai urutan berkas.

## Pengujian

```bash
# siapkan dependensi tes (httpx untuk TestClient Starlette)
uv pip install --python .venv/Scripts/python.exe -r requirements-dev.txt

# 13 uji API (tanpa pytest)
cd backend && .venv/Scripts/python.exe tests/test_api.py

# ringkasan engine dari 3 contoh
cd backend && .venv/Scripts/python.exe -m app.smoke

# tipe + build produksi frontend
cd frontend && ./node_modules/.bin/tsc --noEmit && npm run build
```

Uji API mencakup: jalur bahagia, override tahun, silabus kosong, tahun tidak valid, ekstensi tak
didukung, teks tanpa soal, silabus yang tidak cocok, duplikasi bab, silabus JSON, satu berkas saja,
dan berkas melebihi 6 MB.

**Verifikasi UI headless** (Chrome DevTools Protocol, tanpa dependency):

```bash
cd frontend
node scripts/e2e-capture.mjs     # alur penuh + screenshot, melaporkan error JS/HTTP
node scripts/e2e-errors.mjs      # jalur gagal: backend tidak tersedia
node scripts/capture-sections.mjs        # screenshot per panel (desktop 1440px)
W=390 node scripts/capture-sections.mjs  # screenshot per panel (mobile 390px)
```

Skrip ini menganggap sukses hanya bila `jsExceptions`, `httpErrors`, dan `consoleErrors` kosong,
`mobileOverflow` false, dan tabel/heatmap benar-benar terisi.


## Demo live (Space)

**https://zhabyanrafnan-exam-topic-forecaster.static.hf.space**

Space ini **Static**, jadi seluruh mesin berjalan di browser: tidak ada server, tidak ada GPU,
tidak ada LLM, dan tidak ada berkas yang diunggah ke mana pun. `space-static/engine.js` adalah
port JavaScript 1:1 dari mesin Python di repo ini — hasilnya diverifikasi identik angka per angka
(0,2919 / 0,2682 / 0,1601 pada contoh 3 ujian).

| Berkas | Isi |
|---|---|
| `space-static/index.html` | UI satu halaman |
| `space-static/engine.js` | TF-IDF, cosine, Markov, tren (port dari `backend/app`) |
| `space-static/app.js` | UI: unggah, pembaca PDF (pdf.js), render |
| `space-static/test.mjs` | 29 tes regresi — `node test.mjs` |

Perbedaan penting dari versi backend: PDF dibaca di browser dengan pdf.js, dan item teks
dikelompokkan per baris berdasarkan koordinat Y — tanpa itu semua teks satu halaman menempel
jadi satu baris dan pemecah soal bernomor gagal (bug ini pernah terjadi dan sudah diperbaiki).

Catatan deploy: akun Hugging Face gratis **tidak bisa** membuat Space Docker/Gradio `cpu-basic`
(API menolak dengan `402 Payment Required`) dan ZeroGPU juga terkunci. **Static Space gratis
untuk semua** — itulah sebabnya mesin diport ke JavaScript.

## Deploy

Arsitektur: **frontend statis** di Vercel atau Cloudflare Pages, **mesin pemrosesan teks**
sebagai Docker Space di Hugging Face. Keduanya memakai repo GitHub yang sama.

### Backend → Hugging Face Space (SDK Docker)

1. Buat Space baru: <https://huggingface.co/new-space> → SDK **Docker** → template *Blank*.
2. Space menerima berkas dari **branch khusus** (`hf-space`) yang isinya hanya backend pada root:

   ```bash
   git clone https://github.com/<user>/exam-topic-forecaster.git
   cd exam-topic-forecaster
   git checkout hf-space
   git remote add space https://huggingface.co/spaces/<user>/exam-topic-forecaster-api
   git push space hf-space:main
   ```

3. Space membangun `Dockerfile` (Python 3.12-slim, uvicorn di port **7860**, berjalan sebagai
   UID 1000 sesuai aturan Space). URL hasilnya:
   `https://<user>-exam-topic-forecaster-api.hf.space`
4. Opsional: tambah variable `ALLOWED_ORIGINS` di **Settings → Variables and secrets** dengan
   domain frontend, misal `https://exam-topic-forecaster.vercel.app`. Default kode `*` supaya
   deploy pertama tidak gagal CORS (API ini tanpa autentikasi dan tanpa cookie).

> Space gratis **tidur setelah idle**; permintaan pertama bisa tertunda 20–60 detik.
> UI sudah menampilkan pesan jelas bila backend belum bangun.

### Frontend → Vercel atau Cloudflare Pages

Build-nya **static export** (`output: "export"`), jadi tidak butuh server Node dan artefaknya
sama untuk kedua penyedia.

**Vercel:** import repo → **Root Directory `frontend`** → env `NEXT_PUBLIC_API_URL=https://<space>.hf.space` → Deploy.

**Cloudflare Pages:** *Create project* → repo yang sama → **Build command** `npm run build`,
**Build output directory** `frontend/out`, **Root directory** `frontend`, env
`NEXT_PUBLIC_API_URL=https://<space>.hf.space`.

`NEXT_PUBLIC_API_URL` dibaca **saat build** dan ikut terkunci di bundel JS. Kalau nilainya
diubah, deploy ulang — mengubah env di dashboard saja tidak cukup. Kalau lupa diisi, UI
menampilkan pesan bahwa backend belum dikonfigurasi, bukan error jaringan yang menyesatkan.

### Verifikasi deployment

```bash
cd frontend
node scripts/verify-live.mjs https://<space>.hf.space https://<frontend-domain>
```

Skrip memeriksa `/health`, preflight CORS dari origin frontend, panggilan `/api/analyze`
sungguhan (jumlah bab dan total probabilitas), lalu memuat halaman di Chrome headless dan
melaporkan `jsExceptions`, `httpErrors`, serta `consoleErrors`.

## Batasan yang perlu diketahui

- **PDF hasil scan tidak didukung.** Butuh lapisan teks; ekspor ulang dari Word/Docs atau pakai `.txt`.
- **Ekstraksi nomor soal berbasis aturan.** Naskah dengan penomoran tidak konsisten bisa terpotong
  salah; UI menampilkan jumlah butir per berkas supaya bisa dicek.
- **Bukan jaminan soal keluar.** Ini estimasi statistik dari pola historis. Bobot resmi dan
  kisi-kisi dosen selalu lebih tinggi.
- **Silabus menentukan plafon akurasi.** Bab tanpa kata kunci teknis akan sulit dipetakan;
  sistem melaporkan bab tanpa bukti alih-alih menebak diam-diam.

## Lisensi

MIT.
