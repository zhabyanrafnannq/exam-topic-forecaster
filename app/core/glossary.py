"""Glosarium istilah statistika Indonesia <-> Inggris.

RPS kampus sering berbahasa Inggris sementara bank soal berbahasa Indonesia
(atau sebaliknya). TF-IDF mencocokkan kata, bukan makna, sehingga tanpa
padanan hampir semua soal gagal dipetakan.

Pendekatan: setiap token diperluas dengan padanannya sebelum masuk TF-IDF.
Ini deterministik, tanpa model bahasa, dan bisa diaudit pengguna.
"""
from __future__ import annotations

from typing import Dict, List

# kunci: istilah Inggris (root, tanpa imbuhan) -> padanan Indonesia
EN_TO_ID: Dict[str, str] = {
    "distribution": "distribusi",
    "random": "acak",
    "variable": "peubah",
    "probability": "peluang",
    "density": "kepadatan",
    "cumulative": "kumulatif",
    "function": "fungsi",
    "mass": "massa",
    "expectation": "harapan",
    "expected": "harapan",
    "value": "nilai",
    "mean": "rata",
    "variance": "ragam",
    "moment": "momen",
    "generating": "pembangkit",
    "joint": "bersama",
    "marginal": "marginal",
    "conditional": "bersyarat",
    "independent": "bebas",
    "independence": "bebas",
    "correlation": "korelasi",
    "covariance": "kovariansi",
    "covarian": "kovariansi",
    "discrete": "diskrit",
    "continuous": "kontinu",
    "normal": "normal",
    "binomial": "binomial",
    "poisson": "poisson",
    "gamma": "gamma",
    "uniform": "seragam",
    "exponential": "eksponensial",
    "geometric": "geometrik",
    "sample": "sampel",
    "population": "populasi",
    "hypothesis": "hipotesis",
    "parameter": "parameter",
    "estimation": "estimasi",
    "estimator": "estimator",
    "interval": "interval",
    "confidence": "kepercayaan",
    "test": "uji",
    "regression": "regresi",
    "linear": "linear",
    "matrix": "matriks",
    "vector": "vektor",
    "limit": "limit",
    "convergence": "kekonvergenan",
    "converge": "konvergen",
    "series": "deret",
    "sequence": "barisan",
    "integral": "integral",
    "derivative": "turunan",
    "transformation": "transformasi",
    "skewness": "kemiringan",
    "kurtosis": "kurtosis",
    "median": "median",
    "mode": "modus",
    "quartile": "kuartil",
    "percentile": "persentil",
    "support": "pendukung",
    "event": "kejadian",
    "space": "ruang",
    "proof": "bukti",
    "prove": "bukti",
    "show": "tunjuk",
    "calculate": "hitung",
    "find": "tentu",
    "determine": "tentu",
    "given": "diberi",
    "whether": "apakah",
}

# kebalikannya dibangun otomatis agar satu sumber kebenaran
ID_TO_EN: Dict[str, str] = {}
for _en, _id in EN_TO_ID.items():
    ID_TO_EN.setdefault(_id, _en)


def expand(tokens: List[str]) -> List[str]:
    """Tambahkan padanan tiap token; token asli tetap dipertahankan."""
    out = list(tokens)
    for t in tokens:
        alt = EN_TO_ID.get(t) or ID_TO_EN.get(t)
        if alt and alt not in out:
            out.append(alt)
    return out
