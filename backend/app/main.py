from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import os

from .core.syllabus import extract_topics, to_syllabus_block
from .core.text import extract_text
from .engine import AnalysisError, analyze

MAX_FILE_BYTES = 6 * 1024 * 1024
MAX_FILES = 15

app = FastAPI(title="Exam Topic Forecaster API", version="1.0.0")

_origins = os.getenv("ALLOWED_ORIGINS", "*")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _origins.split(",")] if _origins != "*" else ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {"status": "ok", "service": "exam-topic-forecaster", "docs": "/docs"}


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.post("/api/analyze")
async def analyze_endpoint(
    syllabus: str = Form(""),
    years: str = Form(""),
    files: list[UploadFile] = File(...),
    syllabus_file: UploadFile | None = File(None),
):
    if len(files) > MAX_FILES:
        raise HTTPException(413, f"Maksimal {MAX_FILES} berkas per analisis.")

    # RPS kampus lazim berbentuk tabel Word. Bila pengguna mengunggah berkas
    # silabus, isinya diubah jadi daftar bab; teks tempel tetap didahulukan.
    syllabus_source = "teks"
    if syllabus_file is not None and syllabus_file.filename:
        raw = await syllabus_file.read()
        if not raw:
            raise HTTPException(422, f"Berkas silabus '{syllabus_file.filename}' kosong.")
        if len(raw) > MAX_FILE_BYTES:
            raise HTTPException(413, "Berkas silabus melebihi 6 MB.")
        if not syllabus.strip():
            try:
                names = extract_topics(syllabus_file.filename, raw)
            except Exception as exc:  # noqa: BLE001
                raise HTTPException(422, f"Gagal membaca silabus: {exc}") from exc
            if not names:
                raise HTTPException(
                    422,
                    "Tidak ada daftar bab yang bisa dibaca dari berkas silabus. "
                    "Pastikan ada kolom Bahan Kajian/Materi, atau tempel daftar bab manual.",
                )
            syllabus = to_syllabus_block(names)
            syllabus_source = f"berkas:{syllabus_file.filename}"

    if not syllabus.strip():
        raise HTTPException(422, "Silabus tidak boleh kosong.")

    year_list = []
    for part in (years or "").replace(";", ",").split(","):
        part = part.strip()
        if part:
            if not part.isdigit() or not (1900 <= int(part) <= 2100):
                raise HTTPException(422, f"Tahun '{part}' tidak valid. Gunakan format 2023,2024.")
            year_list.append(int(part))

    exams = []
    for i, f in enumerate(files):
        data = await f.read()
        if not data:
            raise HTTPException(422, f"Berkas '{f.filename}' kosong.")
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(413, f"Berkas '{f.filename}' melebihi 6 MB.")
        try:
            text = extract_text(f.filename or f"berkas-{i+1}.txt", data)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(422, f"Gagal membaca '{f.filename}': {exc}") from exc
        year = year_list[i] if i < len(year_list) else None
        exams.append((f.filename or f"berkas-{i+1}", text, year))

    try:
        result = analyze(syllabus, exams)
    except AnalysisError as exc:
        raise HTTPException(422, str(exc)) from exc

    result["meta"]["input_files"] = [e[0] for e in exams]
    result["meta"]["syllabus_source"] = syllabus_source
    return JSONResponse(result)


@app.exception_handler(Exception)
async def unhandled(_request, exc):  # pragma: no cover
    return JSONResponse(
        status_code=500,
        content={"detail": "Analisis gagal diproses. Coba kurangi jumlah/ukuran berkas."},
    )
