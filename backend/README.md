---
title: Exam Topic Forecaster API
emoji: 📚
colorFrom: indigo
colorTo: green
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: Petakan soal UTS/UAS ke bab silabus, tanpa LLM
---

# Exam Topic Forecaster — API

Mesin pemrosesan teks untuk platform **Analisis Silabus & Prediksi Tren Soal Ujian**.
Menerima silabus/RPS plus bank soal UTS/UAS beberapa tahun, lalu mengembalikan
peringkat bab berdasarkan peluang kemunculan.

Metode: **TF-IDF + cosine similarity** (implementasi numpy sendiri), **rantai Markov
orde-1** antar tahun, **regresi tren linear**, dan **recency decay**. Tanpa LLM,
tanpa API model bahasa — hasilnya deterministik dan bisa diaudit pengguna.

## Endpoint

| Metode | Path | Keterangan |
|---|---|---|
| GET | `/health` | Cek kesiapan |
| GET | `/docs` | Dokumentasi interaktif (Swagger) |
| POST | `/api/analyze` | Multipart: `syllabus` atau `syllabus_file`, `files[]`, `years` |

Batas: maksimal 15 berkas, 6 MB per berkas, tipe PDF (berlapis teks), DOCX, TXT.

Frontend mahasiswa dideploy terpisah (Vercel/Cloudflare Pages) dan memanggil
endpoint ini; atur origin yang diizinkan lewat variabel `ALLOWED_ORIGINS`.
