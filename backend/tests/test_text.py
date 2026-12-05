"""Uji unit lapisan teks — fokus: stemming tidak boleh merusak istilah akademik."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from app.core.text import light_stem, tokenize, split_questions, detect_year  # noqa: E402

# Istilah yang dulu rusak oleh pemotongan awalan naif. Semua harus utuh.
MUST_SURVIVE = [
    "distribusi", "diskrit", "kontinu", "bersama", "bersyarat", "peluang", "peubah",
    "pembangkit", "momen", "ragam", "harapan", "acak", "normal", "gamma", "marginal",
    "kovariansi", "linearitas", "kumulatif", "binomial", "poisson", "konvergen",
]

# Pasangan yang dulu bertabrakan jadi satu kata dasar yang sama.
MUST_DIFFER = [("peubah", "perubahan"), ("bersama", "sama"), ("peluang", "luang")]


def test_istilah_akademik_utuh():
    for w in MUST_SURVIVE:
        assert light_stem(w) == w, f"'{w}' berubah jadi '{light_stem(w)}'"


def test_tidak_ada_tabrakan_kata():
    for a, b in MUST_DIFFER:
        assert light_stem(a) != light_stem(b), f"'{a}' dan '{b}' bertabrakan"


def test_kata_kerja_tetap_dinormalkan():
    # stemming masih berguna untuk kata berimbuhan
    assert light_stem("menghitung") == light_stem("dihitung") == light_stem("perhitungan")


def test_tidak_menyisakan_gugus_konsonan():
    for w in ("distribusi", "diskrit", "kontinu"):
        out = light_stem(w)
        assert len(out) >= 2
        assert not (out[0] not in "aeiou" and out[1] not in "aeiou"), f"'{w}' -> '{out}'"


def test_stopword_dibuang():
    toks = tokenize("Tentukan nilai harapan dari peubah acak tersebut dengan distribusi binomial")
    assert "tentukan" not in toks and "dari" not in toks and "dengan" not in toks
    assert "harapan" in toks and "peubah" in toks and "distribusi" in toks


def test_pemecahan_soal_bernomor():
    text = """UTS Statistika Matematika 2023

1. Diketahui X berdistribusi binomial. Hitung P(X=3). (25 poin)
2. Tentukan fungsi pembangkit momen dari Y. (25 poin)
3. Buktikan bahwa nilai harapan bersifat linear. (25 poin)
4. Hitung distribusi marginal dari f(x,y). (25 poin)
"""
    qs = split_questions(text)
    assert len(qs) == 4, f"harus 4 soal, dapat {len(qs)}"
    assert all(isinstance(q, str) for q in qs)
    assert qs[0].startswith("Diketahui X"), qs[0][:40]
    assert "marginal" in qs[3]


def test_deteksi_tahun():
    assert detect_year("UTS-Statmat-2023.txt") == 2023
    assert detect_year("uas_2024_final.pdf") == 2024
    assert detect_year("tanpa-tahun.txt") is None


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
