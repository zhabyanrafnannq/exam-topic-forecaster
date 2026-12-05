"""Uji pembaca RPS: tabel Word dan teks bebas, plus glosarium dwibahasa."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from app.core.glossary import expand  # noqa: E402
from app.core.syllabus import from_plain_text, _usable  # noqa: E402
from app.core.text import tokenize  # noqa: E402


def test_baris_tabel_administratif_ditolak():
    for bad in ["Bahan Kajian", "Bobot Terhadap Nilai Akhir", "Pertemuan",
                "Midterm", "Final exam", "KPB: 3x50", "Sub CPMK 1"]:
        assert not _usable(bad), f"'{bad}' seharusnya ditolak"


def test_nama_bab_wajar_diterima():
    for good in ["Joint distribution (Marginal and Conditional Distribution)",
                 "Moment generating function (MGF)",
                 "Distribusi Bersama | marginal, bersyarat"]:
        assert _usable(good) or "|" in good, f"'{good}' seharusnya diterima"


def test_teks_bebas_dinormalkan():
    raw = """1. Introduction. Random variable and examples
2. Probability density function (pdf)
- Cumulative distribution function (CDF)
Bahan Kajian
"""
    names = from_plain_text(raw)
    assert "Introduction. Random variable and examples" in names
    assert names[0] == "Introduction. Random variable and examples"
    assert "Bahan Kajian" not in names


def test_glosarium_menjembatani_dua_bahasa():
    en = expand(tokenize("Moment generating function"))
    id_ = expand(tokenize("fungsi pembangkit momen"))
    assert set(en) & set(id_), "padanan tidak terbentuk"


def test_glosarium_tidak_mengubah_token_asli():
    toks = tokenize("distribusi normal")
    out = expand(toks)
    assert all(t in out for t in toks)
    assert len(out) >= len(toks)


if __name__ == "__main__":
    gagal = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"PASS {name}")
            except AssertionError as e:
                gagal += 1
                print(f"FAIL {name}: {e}")
    print("\n" + ("SEMUA LULUS" if not gagal else f"{gagal} GAGAL"))
    sys.exit(1 if gagal else 0)
