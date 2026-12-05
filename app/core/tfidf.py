"""TF-IDF + cosine similarity implementasi sendiri (numpy saja, tanpa scikit-learn).

Tujuannya: cold start di Render tetap cepat dan dependensi tetap kecil.
"""

from __future__ import annotations

import math
from typing import Dict, List, Sequence

import numpy as np


class TfidfSpace:
    def __init__(self, docs: Sequence[List[str]], min_df: int = 1):
        self.vocab: Dict[str, int] = {}
        df: Dict[str, int] = {}
        for toks in docs:
            for t in set(toks):
                df[t] = df.get(t, 0) + 1
        for t in sorted(df, key=lambda k: (-df[k], k)):
            if df[t] >= min_df:
                self.vocab[t] = len(self.vocab)
        self.idf = np.zeros(len(self.vocab), dtype=np.float64)
        n = max(len(docs), 1)
        for t, i in self.vocab.items():
            self.idf[i] = math.log((1.0 + n) / (1.0 + df[t])) + 1.0

    def transform(self, docs: Sequence[List[str]]) -> np.ndarray:
        m = np.zeros((len(docs), len(self.vocab)), dtype=np.float64)
        for r, toks in enumerate(docs):
            if not toks:
                continue
            counts: Dict[str, int] = {}
            for t in toks:
                counts[t] = counts.get(t, 0) + 1
            for t, c in counts.items():
                j = self.vocab.get(t)
                if j is None:
                    continue
                m[r, j] = (1.0 + math.log(c)) * self.idf[j]
            norm = np.linalg.norm(m[r])
            if norm > 0:
                m[r] /= norm
        return m


def cosine_matrix(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Kedua matriks sudah dinormalisasi L2, jadi cukup dot product."""
    return a @ b.T
