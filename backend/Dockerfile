# Hugging Face Space (SDK: docker) — mesin pemrosesan teks Exam Topic Forecaster.
# Space mewajibkan aplikasi mendengarkan di 0.0.0.0:7860 dan berjalan sebagai
# pengguna UID 1000, jadi container tidak dijalankan sebagai root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Dependensi dipisah dari kode agar cache layer tidak batal saat kode berubah.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

RUN useradd --create-home --uid 1000 user && chown -R user:user /app
USER user
ENV HOME=/home/user

EXPOSE 7860

# Satu worker: analisis TF-IDF/Markov murni numpy dan cepat, memori Space
# gratis lebih aman dipakai satu proses.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
