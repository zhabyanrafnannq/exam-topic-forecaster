
import json, pathlib, sys, os
base = pathlib.Path(r"C:\Users\zhabyan\Downloads\exam-topic-forecaster\backend")
sys.path.insert(0, str(base))
from fastapi.testclient import TestClient
from app.main import app
c = TestClient(app)
SYL = "\n".join([
 "Peubah Acak Diskrit | distribusi binomial, distribusi poisson, fungsi massa peluang",
 "Fungsi Pembangkit Momen | momen, nilai harapan, ragam",
 "Distribusi Kontinu | fungsi kepadatan peluang, distribusi kumulatif, distribusi normal",
 "Distribusi Bersama | distribusi marginal, distribusi bersyarat, peubah acak ganda",
 "Nilai Harapan Bersyarat | nilai harapan, linearitas, kovariansi",
 "Kekonvergenan | konvergen dalam peluang, hukum bilangan besar",
])
files=[]
for n in ["UTS-Statmat-2022.txt","UTS-Statmat-2023.txt","UTS-Statmat-2024.txt","UTS-Statmat-2025.docx","UAS-Statmat-2025.pdf"]:
    p = base/"samples"/n
    files.append(("files",(n, p.read_bytes(), "application/octet-stream")))
r = c.post("/api/analyze", data={"syllabus":SYL,"years":""}, files=files)
print("status", r.status_code)
d = r.json()
if r.status_code != 200:
    print(d); sys.exit(1)
print("meta", json.dumps(d["meta"], ensure_ascii=False))
print("exams", d["exams"])
for t in d["topics"][:8]:
    print("  %d. %.3f %-8s %-30s %s" % (t["rank"], t["probability"], t["signal"], t["name"], t["share_series"]))
print("sum", round(sum(t["probability"] for t in d["topics"]), 6))
print("warnings", d["warnings"])
pathlib.Path(r"C:\Users\zhabyan\Downloads\exam-topic-forecaster\backend\tests\_result_full.json").write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
print("saved")
