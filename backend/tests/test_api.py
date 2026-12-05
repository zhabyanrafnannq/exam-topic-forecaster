"""Uji end-to-end API: python -m pytest tests -q  atau python tests/test_api.py"""
import io
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

SAMPLE_DIR = pathlib.Path(__file__).resolve().parent.parent / "samples"
SYLLABUS = """Peubah Acak Diskrit | distribusi binomial, distribusi poisson, fungsi massa peluang
Fungsi Pembangkit Momen | momen, nilai harapan, ragam
Distribusi Kontinu | fungsi kepadatan peluang, distribusi kumulatif, distribusi normal
Distribusi Bersama | distribusi marginal, distribusi bersyarat, peubah acak ganda
Nilai Harapan Bersyarat | nilai harapan, linearitas, kovariansi
Kekonvergenan | konvergen dalam peluang, hukum bilangan besar
"""

client = TestClient(app)


def files(n=3):
    out = []
    for f in sorted(SAMPLE_DIR.glob("*.txt"))[:n]:
        out.append(("files", (f.name, io.BytesIO(f.read_bytes()), "text/plain")))
    return out


def call(**over):
    data = {"syllabus": SYLLABUS, "years": ""}
    data.update(over)
    return client.post("/api/analyze", data=data, files=files())


def test_health():
    assert client.get("/health").json()["status"] == "healthy"


def test_root():
    assert client.get("/").json()["service"] == "exam-topic-forecaster"


def test_happy_path():
    r = call()
    assert r.status_code == 200, r.text
    d = r.json()
    assert abs(sum(t["probability"] for t in d["topics"]) - 1.0) < 1e-6
    assert d["meta"]["questions_matched"] > 0
    assert d["meta"]["years"] == [2022, 2023, 2024]
    assert [t["rank"] for t in d["topics"]] == list(range(1, len(d["topics"]) + 1))
    assert d["topics"][0]["probability"] >= d["topics"][-1]["probability"]
    assert len(d["matrix"]["rows"]) == len(d["topics"])
    assert all(len(row["values"]) == len(d["matrix"]["years"]) for row in d["matrix"]["rows"])
    assert d["study_plan"]["blocks"]
    assert 0 <= d["meta"]["match_rate"] <= 1


def test_years_override():
    r = client.post(
        "/api/analyze",
        data={"syllabus": SYLLABUS, "years": "2019,2020,2021"},
        files=files(),
    )
    assert r.status_code == 200, r.text
    assert r.json()["meta"]["years"] == [2019, 2020, 2021]


def test_empty_syllabus():
    r = client.post("/api/analyze", data={"syllabus": "   ", "years": ""}, files=files())
    assert r.status_code in (400, 422)


def test_bad_year():
    r = client.post("/api/analyze", data={"syllabus": SYLLABUS, "years": "dua ribu"}, files=files())
    assert r.status_code == 422


def test_unsupported_extension():
    r = client.post(
        "/api/analyze",
        data={"syllabus": SYLLABUS, "years": ""},
        files=[("files", ("soal.rtf", io.BytesIO(b"hello"), "application/rtf"))],
    )
    assert r.status_code == 422
    assert "belum didukung" in r.json()["detail"]


def test_text_without_questions():
    r = client.post(
        "/api/analyze",
        data={"syllabus": SYLLABUS, "years": "2024"},
        files=[("files", ("kosong.txt", io.BytesIO(b"hanya satu kalimat pendek"), "text/plain"))],
    )
    assert r.status_code == 422


def test_mismatched_syllabus():
    r = client.post(
        "/api/analyze",
        data={"syllabus": "Sejarah Kuno\nFilsafat Yunani", "years": "2024"},
        files=files(1),
    )
    assert r.status_code == 422
    assert "cocok" in r.json()["detail"]


def test_duplicate_syllabus_lines():
    r = client.post(
        "/api/analyze",
        data={"syllabus": "Distribusi Bersama\nDistribusi Bersama\nDistribusi Poisson", "years": ""},
        files=files(),
    )
    assert r.status_code == 200
    assert len(r.json()["topics"]) == 2


def test_json_syllabus():
    payload = json.dumps({"topics": [
        {"nama": "Distribusi Bersama", "kata_kunci": "marginal, bersyarat"},
        {"nama": "Fungsi Pembangkit Momen", "keywords": ["momen"]},
    ]})
    r = client.post("/api/analyze", data={"syllabus": payload, "years": ""}, files=files())
    assert r.status_code == 200, r.text


def test_single_exam():
    r = client.post("/api/analyze", data={"syllabus": SYLLABUS, "years": ""}, files=files(1))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["meta"]["exams"] == 1


def test_oversize_file():
    big = io.BytesIO(b"1. soal\n" + b"a" * (6 * 1024 * 1024 + 10))
    r = client.post(
        "/api/analyze",
        data={"syllabus": SYLLABUS, "years": ""},
        files=[("files", ("besar.txt", big, "text/plain"))],
    )
    assert r.status_code == 413


if __name__ == "__main__":
    failed = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print("PASS", name)
            except AssertionError as exc:
                failed += 1
                print("FAIL", name, "->", str(exc)[:300])
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print("ERROR", name, "->", type(exc).__name__, str(exc)[:300])
    print("\nselesai:", "SEMUA LULUS" if failed == 0 else f"{failed} gagal")
    sys.exit(1 if failed else 0)
