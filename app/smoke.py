"""Uji cepat engine tanpa server: python -m app.smoke"""
import json
import pathlib

from .engine import analyze

SAMPLE_DIR = pathlib.Path(__file__).resolve().parent.parent / "samples"

SYLLABUS = """Peubah Acak Diskrit | distribusi binomial, distribusi poisson, fungsi massa peluang
Fungsi Pembangkit Momen | momen, nilai harapan, ragam
Distribusi Kontinu | fungsi kepadatan peluang, distribusi kumulatif, distribusi normal, distribusi seragam
Distribusi Bersama | distribusi marginal, distribusi bersyarat, peubah acak ganda
Nilai Harapan Bersyarat | nilai harapan, linearitas, kovariansi
Kekonvergenan | konvergen dalam peluang, hukum bilangan besar, teorema limit pusat
"""


def main() -> None:
    exams = []
    for f in sorted(SAMPLE_DIR.glob("*.txt")):
        exams.append((f.name, f.read_text(encoding="utf-8"), None))
    res = analyze(SYLLABUS, exams)
    print(json.dumps(res["meta"], indent=2, ensure_ascii=False))
    print("\nPeringkat:")
    for t in res["topics"]:
        print(f"  {t['rank']}. {t['probability']:.3f}  {t['signal']:8s} {t['name']}")
    print("\nWarnings:", res["warnings"])
    print("\nMatriks baris (porsi):")
    print("  tahun", res["matrix"]["years"])
    for row in res["matrix"]["rows"][:6]:
        print(f"  {row['name'][:34]:34s}", [round(v, 2) for v in row["values"]])
    total = sum(t["probability"] for t in res["topics"])
    print("\njumlah probabilitas =", round(total, 6))


if __name__ == "__main__":
    main()
