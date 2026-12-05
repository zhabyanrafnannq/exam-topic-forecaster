"""Ekstraksi teks dan normalisasi Bahasa Indonesia ringan (tanpa LLM, tanpa stemmer berat)."""

from __future__ import annotations

import io
import re
import unicodedata
from typing import List

# ---------------------------------------------------------------- stopwords
# Stopword Indonesia + kata pengisi naskah ujian.
# Satu sumber; tokenizer memakai himpunan ini apa adanya.
STOPWORDS = {
    "yang", "dan", "di", "ke", "dari", "untuk", "pada", "dengan", "dalam", "adalah", "ini", "itu",
    "atau", "juga", "akan", "dapat", "telah", "sudah", "oleh", "sebagai", "karena", "agar", "bila",
    "jika", "maka", "sehingga", "namun", "tetapi", "serta", "antara", "tanpa", "bagi", "terhadap",
    "secara", "lebih", "sangat", "tidak", "bukan", "ada", "ialah", "merupakan", "harus", "bisa",
    "para", "kami", "kita", "anda", "mereka", "dia", "ia", "saya", "saat", "ketika", "bagaimana",
    "mengapa", "apa", "apakah", "berapa", "semua", "setiap", "suatu", "sebuah", "hal", "cara",
    "contoh", "berikut", "tersebut", "diberi", "diberikan", "misal", "misalkan", "andaikan",
    "anggap", "penerapan", "terapkan", "gunakan", "yaitu", "yakni", "supaya", "umum", "khusus",
    "lain", "lainnya", "saja", "hanya", "masih", "perlu", "soal", "jawaban", "jawab", "jelaskan",
    "sebutkan", "hitung", "hitunglah", "uraikan", "berikan", "tuliskan", "tentukan", "tentukanlah",
    "buatlah", "buat", "gambarkan", "lengkapi", "bandingkan", "deskripsikan", "definisikan",
    "masing", "masing-masing", "poin", "bobot", "nilai", "skor", "benar", "salah", "pilihlah",
    "pilih", "kerjakan", "lakukan", "carilah", "terangkan", "nyatakan", "susunlah", "susun",
    "apabila", "bilamana", "perhatikan", "diketahui", "diminta", "selesaikan",
}

# Awalan diurutkan dari yang paling panjang agar "pembangkit" -> "bangkit", bukan "mbangkit".
_PREFIXES = (
    "memperkan", "diperkan", "berke", "menge", "penge",
    "meng", "meny", "mem", "men", "peng", "peny", "pem", "pen",
    "di", "ter", "ber", "pe", "per", "se", "ke", "me", "be",
)
_SUFFIXES = ("kannya", "annya", "nya", "kan", "lah", "kah", "pun", "an", "ku", "mu")

# Istilah akademik yang TIDAK boleh di-stem. Tanpa daftar ini, pemotongan awalan
# merusak kata kunci terpenting: "distribusi" -> "stribusi", "diskrit" -> "skrit",
# "bersama" -> "sama", "peluang" -> "luang", "peubah" -> "ubah" (bertabrakan
# dengan "perubahan"). Stemming hanya berguna untuk kata kerja, bukan kata benda teknis.
_KEEP = frozenset("""
distribusi diskrit kontinu bersyarat bersama peluang peubah pembangkit bangkit momen
ragam harapan nilai variabel acak sampel populasi hipotesis parameter estimasi estimator
interval uji regresi korelasi kovariansi variansi kuartil median modus mean rata simpangan
baku normal binomial poisson geometrik eksponensial gamma beta uniform seragam
marginal gabungan likelihood posterior prior bayes fisher kendall spearman pearson
matriks vektor skalar baris kolom invers determinan transpose jacobian hessian gradien
turunan integral diferensial limit deret barisan konvergen divergen kontinuitas
transformasi laplace fourier konvolusi periode amplitudo frekuensi fasa
bilangan bulat cacah asli rasional irasional kompleks riil real imajiner
fungsi relasi himpunan grup ring lapangan isomorfisme homomorfisme
linear linearitas kuadrat pangkat akar logaritma eksponen trigonometri
data datum observasi survei sampling sensus kuesioner wawancara
probabilitas peluang kejadian ruang contoh saling bebas saling lepas
semesta keanggotaan partisi kombinatorik permutasi kombinasi faktorial
waktu deret stasioner autokorelasi musiman moving average peramalan
hipotesa signifikansi galat galatbaku residu korelasi koefisien
silabus kurikulum kompetensi capaian indikator materi pokok subpokok
""".split())


def strip_accents(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")


def light_stem(word: str) -> str:
    """Stemming Indonesia sangat ringan — cukup untuk pencocokan kata kunci TF-IDF.

    Deterministik dan aman: istilah akademik dilindungi daftar _KEEP, dan awalan
    hanya dipotong bila sisanya masih >= 5 huruf sehingga kata dasar tidak rusak.
    """
    if len(word) <= 6 or word in _KEEP:
        return word
    for suf in _SUFFIXES:
        if word.endswith(suf) and len(word) - len(suf) >= 5:
            word = word[: -len(suf)]
            break
    if word in _KEEP:
        return word
    # Hanya SATU awalan, yaitu yang paling panjang cocok. Percabangan ke awalan
    # pendek ("menentukan" -> "me"+"nentu") menghasilkan kata dasar palsu.
    # Coba awalan dari yang terpanjang; yang pertama menghasilkan kata dasar wajar dipakai.
    # "perhitungan" harus lewat "per", bukan "pe" (yang menyisakan "rhitung") — karena itu
    # kandidat yang tidak wajar dilewati, bukan menghentikan pencarian.
    for pre in _PREFIXES:
        if not word.startswith(pre):
            continue
        rest = word[len(pre) :]
        if len(rest) < 5 or rest in _KEEP:
            continue
        # tolak sisa yang dimulai gugus dua konsonan (mis. "skrit", "stribusi", "rhitung")
        if rest[0] not in "aeiou" and rest[1] not in "aeiou":
            continue
        word = rest
        break
    return word


def tokenize(text: str) -> List[str]:
    text = strip_accents(text.lower())
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    out: List[str] = []
    for raw in text.split():
        if len(raw) < 3 or raw.isdigit():
            continue
        if raw in STOPWORDS:
            continue
        tok = light_stem(raw)
        if len(tok) < 3 or tok in STOPWORDS:
            continue
        out.append(tok)
    return out


# ---------------------------------------------------------------- ekstraksi berkas
MAX_PDF_PAGES = 60


def extract_pdf(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    chunks = []
    for page in reader.pages[:MAX_PDF_PAGES]:
        try:
            chunks.append(page.extract_text() or "")
        except Exception:
            continue
    text = "\n".join(chunks)
    if len(text.strip()) < 40:
        raise ValueError(
            "PDF tidak menghasilkan teks — kemungkinan hasil scan/gambar. "
            "Gunakan PDF hasil ekspor Word, atau tempel soalnya sebagai .txt."
        )
    return text


def extract_docx(data: bytes) -> str:
    import docx

    doc = docx.Document(io.BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            parts.append(" | ".join(c.text.strip() for c in row.cells))
    return "\n".join(p for p in parts if p.strip())


def extract_text(filename: str, data: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        return extract_pdf(data)
    if name.endswith(".docx"):
        return extract_docx(data)
    if name.endswith((".txt", ".md", ".csv")):
        for enc in ("utf-8", "utf-8-sig", "cp1252", "latin-1"):
            try:
                return data.decode(enc)
            except UnicodeDecodeError:
                continue
        return data.decode("utf-8", errors="replace")
    raise ValueError(f"Format berkas '{filename}' belum didukung. Gunakan PDF, DOCX, atau TXT.")


# ---------------------------------------------------------------- pemecahan soal
_NUM_LINE = re.compile(r"(?m)^[ \t]*(\d{1,2})[.)]\s+(?=\S)")
_HEADER_NOISE = re.compile(
    r"(?im)^\s*(halaman|page)\s*\d+(\s*(dari|of)\s*\d+)?\s*$|^\s*\d+\s*$"
)


def clean_headers(text: str) -> str:
    lines = []
    for line in text.splitlines():
        if _HEADER_NOISE.match(line):
            continue
        lines.append(line)
    # buang baris berulang (header/footer berjalan) yang muncul >= 3x dan pendek
    counts: dict[str, int] = {}
    norm = [re.sub(r"\s+", " ", l).strip().lower() for l in lines]
    for l in norm:
        if 3 <= len(l) <= 60:
            counts[l] = counts.get(l, 0) + 1
    out = []
    for line, n in zip(lines, norm):
        if counts.get(n, 0) >= 3 and len(n) <= 60:
            continue
        out.append(line)
    return "\n".join(out)


def split_questions(text: str) -> List[str]:
    """Pecah naskah ujian menjadi butir soal. Nomor '1.' / '1)' jadi penanda utama."""
    text = clean_headers(text)
    matches = list(_NUM_LINE.finditer(text))
    # validasi: penanda nomor harus berurutan wajar (1,2,3,...) agar tidak salah potong
    seq: list[re.Match] = []
    expect = 1
    for m in matches:
        num = int(m.group(1))
        if num == expect or (num == 1 and expect == 1):
            seq.append(m)
            expect = num + 1
        elif num == 1 and len(seq) >= 2:
            seq.append(m)
            expect = 2
    if len(seq) < 2:
        blocks = [b.strip() for b in re.split(r"\n\s*\n\s*\n", text) if b.strip()]
        if len(blocks) >= 2:
            return [b for b in blocks if len(b) > 25][:60]
        single = text.strip()
        return [single] if len(single) > 25 else []

    questions = []
    for i, m in enumerate(seq):
        start = m.start()
        end = seq[i + 1].start() if i + 1 < len(seq) else len(text)
        chunk = text[start:end].strip()
        chunk = _NUM_LINE.sub("", chunk, count=1).strip()
        if len(chunk) >= 20:
            questions.append(chunk)
    return questions[:80]


_MARK = re.compile(r"(?i)\(?\s*(\d{1,3})\s*(poin|point|pts|nilai|bobot|%)", )


def question_weight(text: str) -> float:
    m = _MARK.search(text)
    if m:
        try:
            v = float(m.group(1))
            if 1 <= v <= 100:
                return v
        except ValueError:
            pass
    return 1.0


_YEAR = re.compile(r"(20\d{2})")


def detect_year(filename: str, text: str = "") -> int | None:
    m = _YEAR.search(filename or "")
    if m:
        return int(m.group(1))
    # "2023/2024" -> ambil tahun terakhir
    pairs = re.findall(r"(20\d{2})\s*/\s*(20\d{2})", text or "")
    if pairs:
        return int(pairs[0][1])
    m = _YEAR.search(text or "")
    return int(m.group(1)) if m else None
