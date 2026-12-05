"""Ubah RPS/Silabus menjadi daftar bab yang bisa dibaca engine.

Masalah nyata: RPS kampus hampir selalu berbentuk TABEL Word, bukan teks
"Bab | kata kunci". Kolom yang relevan biasanya bernama "Bahan Kajian",
"Materi Pembelajaran", atau "Pokok Bahasan".
"""
from __future__ import annotations

import io
import re
from typing import List

_TOPIC_HEADER = re.compile(
    r"(bahan\s+kajian|materi\s+(pembelajaran|perkuliahan|kajian)|pokok\s+bahasan"
    r"|topik\s+(pembelajaran|perkuliahan)|sub\s*pokok)",
    re.I,
)

_NOISE = re.compile(
    r"^(kpb|kpm|kpt|kegiatan|alokasi|waktu|bobot|teknik|indikator|kognitif|afektif"
    r"|psikomotorik|kriteria|bentuk|metode|penugasan|pertemuan|sub\s*cpmk|sub-cpmk"
    r"|capaian|deskripsi|aspek|total|no\.?|kode|sks|semester|dosen|pengesahan"
    r"|mahasiswa|program\s+studi|fakultas|rumpun|mata\s+kuliah|model\s+pertemuan)\b",
    re.I,
)

_LEAD = re.compile(r"^\s*(?:[-*\u2022]|\d+[.)]|[a-z][.)])\s*", re.I)

# Judul kolom itu sendiri ikut terbaca sebagai sel; dan ujian bukan bab materi.
_DROP = re.compile(
    r"^(bahan\s+kajian|kemampuan\s+yang\s+diharapkan|bentuk\s+pembelajaran"
    r"|teknik\s+dan\s+indikator\s+penilaian|bobot\s+terhadap\s+nilai\s+akhir"
    r"|kegiatan\s+proses\s+belajar|alokasi\s+waktu"
    r"|midterm|mid\s*term|uts|uas|final\s*exam|ujian\s+(tengah|akhir)\s+semester"
    r"|libur|cuti|holiday|remidial|remedial|review)\s*$",
    re.I,
)


def _clean(cell: str) -> str:
    """Rapikan satu sel tabel: buang newline berlebih dan awalan penomoran."""
    s = re.sub(r"\s+", " ", (cell or "").replace("\n", " ")).strip()
    s = _LEAD.sub("", s)
    return s.strip(" .;:-")


def _usable(name: str) -> bool:
    """Saring kandidat nama bab: cukup panjang, bukan baris administratif."""
    if not name or len(name) < 4 or len(name) > 90:
        return False
    if _NOISE.match(name) or _DROP.match(name):
        return False
    letters = sum(ch.isalpha() for ch in name)
    return letters >= max(4, len(name) // 3)


def _dedupe(items: List[str]) -> List[str]:
    seen = set()
    out = []
    for it in items:
        key = re.sub(r"[^a-z0-9]+", "", it.lower())
        if key and key not in seen:
            seen.add(key)
            out.append(it)
    return out


def from_docx_tables(data: bytes) -> List[str]:
    """Ambil kolom materi dari tabel RPS. Mengembalikan [] bila tidak ditemukan."""
    import docx

    try:
        doc = docx.Document(io.BytesIO(data))
    except Exception:  # noqa: BLE001 - berkas rusak bukan urusan modul ini
        return []

    found = []
    for table in doc.tables:
        rows = table.rows
        if len(rows) < 3:
            continue
        col = None
        header_idx = None
        for ri, row in enumerate(rows[:4]):
            for ci, cell in enumerate(row.cells):
                if _TOPIC_HEADER.search(cell.text or ""):
                    col, header_idx = ci, ri
                    break
            if col is not None:
                break
        if col is None:
            continue
        for row in rows[header_idx + 1 :]:
            cells = row.cells
            if col >= len(cells):
                continue
            name = _clean(cells[col].text)
            if _usable(name):
                found.append(name)
    return _dedupe(found)


def from_plain_text(raw: str) -> List[str]:
    """Ambil nama bab dari teks bebas: baris bernomor, berbutir, atau 'Bab X'."""
    out = []
    for line in (raw or "").splitlines():
        s = _clean(line)
        if not _usable(s):
            continue
        s = re.split(r"\s+[|;]\s+", s)[0].strip()
        if _usable(s):
            out.append(s)
    return _dedupe(out)


def to_syllabus_block(names: List[str]) -> str:
    """Susun jadi format yang dipahami parse_syllabus: satu bab per baris."""
    return "\n".join(n for n in names if n)


def extract_topics(filename: str, data: bytes) -> List[str]:
    """Titik masuk: pilih pembaca sesuai jenis berkas."""
    name = (filename or "").lower()
    if name.endswith((".docx", ".doc")):
        names = from_docx_tables(data)
        if names:
            return names[:60]
        try:
            import docx

            doc = docx.Document(io.BytesIO(data))
            raw = "\n".join(p.text for p in doc.paragraphs)
        except Exception:  # noqa: BLE001
            return []
        return from_plain_text(raw)[:60]
    from .text import extract_text

    return from_plain_text(extract_text(filename, data))[:60]
