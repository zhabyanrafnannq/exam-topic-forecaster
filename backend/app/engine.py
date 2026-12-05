"""Engine analisis: pemetaan soal -> bab silabus (TF-IDF/cosine), bobot frekuensi,
dan prakiraan tahun depan dengan rantai Markov orde-1 + tren linear.

Deterministik, tanpa model bahasa besar, jalan di 1 vCPU Render.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

from .core.glossary import expand as expand_bilingual
from .core.text import detect_year, question_weight, split_questions, tokenize
from .core.tfidf import TfidfSpace

ALPHA = 0.6              # smoothing Dirichlet untuk bab yang belum pernah keluar
RECENCY_DECAY = 0.85     # bobot tahun; makin lama makin kecil
MATCH_THRESHOLD = 0.06   # cosine minimum agar soal dianggap milik sebuah bab
MAX_TOPICS = 60
MAX_EXAMS = 15
PERSISTENCE = 0.35       # peluang bab yang sama bertahan di ujian berikutnya


class AnalysisError(ValueError):
    """Pesan aman ditampilkan ke pengguna."""


# ------------------------------------------------------------------ model masukan
@dataclass
class Topic:
    id: str
    name: str
    keywords: List[str] = field(default_factory=list)

    def doc_tokens(self) -> List[str]:
        toks = tokenize(self.name)
        for kw in self.keywords:
            toks.extend(tokenize(kw) * 3)   # kata kunci 3x lebih dominan dari judul
        return toks


@dataclass
class Exam:
    year: int
    label: str
    questions: List[str] = field(default_factory=list)


# ------------------------------------------------------------------ parser silabus
_LEADING_NO = re.compile(r"^\s*(?:bab|pertemuan|topik|materi)?\s*\d+[.)]?\s*[-–:]?\s*", re.I)
_BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s*")
_HEADER_LINE = re.compile(r"^\s*(?:no\.?|daftar|silabus|rps|mata kuliah|capaian)\b", re.I)


def parse_syllabus(raw: str) -> List[Topic]:
    raw = (raw or "").strip()
    if not raw:
        raise AnalysisError("Silabus/RPS masih kosong. Tempel daftar bab beserta kata kuncinya.")

    if raw[0] in "[{":
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise AnalysisError(f"JSON silabus tidak valid di posisi {exc.pos}: {exc.msg}") from exc
        items = data.get("topics") if isinstance(data, dict) else data
        if not isinstance(items, list):
            raise AnalysisError('JSON silabus harus berupa daftar bab atau {"topics": [...]}.')
        topics: List[Topic] = []
        for it in items:
            if isinstance(it, str):
                name, kws = it, []
            elif isinstance(it, dict):
                name = str(it.get("name") or it.get("nama") or it.get("bab") or "").strip()
                kws = it.get("keywords") or it.get("kata_kunci") or []
                if isinstance(kws, str):
                    kws = re.split(r"[,;]", kws)
            else:
                continue
            if not name:
                continue
            topics.append(Topic(id="", name=name, keywords=[str(k).strip() for k in kws if str(k).strip()]))
        return _finalize(topics)

    topics = []
    for line in raw.splitlines():
        line = line.strip()
        if len(line) < 3 or _HEADER_LINE.match(line):
            continue
        name, kws = line, []
        if "|" in line:
            name, kw_part = line.split("|", 1)
            kws = re.split(r"[,;]", kw_part)
        elif ";" in line:
            name, kw_part = line.split(";", 1)
            kws = re.split(r"[,;]", kw_part)
        elif line.count(",") >= 2:
            parts = [p.strip() for p in line.split(",")]
            name, kws = parts[0], parts[1:]
        name = _BULLET.sub("", _LEADING_NO.sub("", name)).strip(" -–:\t")
        if not name:
            continue
        topics.append(Topic(id="", name=name, keywords=[k.strip() for k in kws if k.strip()]))
    return _finalize(topics)


def _finalize(topics: List[Topic]) -> List[Topic]:
    unique: Dict[str, Topic] = {}
    for t in topics:
        key = re.sub(r"\W+", "", t.name.lower())
        if not key:
            continue
        if key in unique:
            extra = [k for k in t.keywords if k not in unique[key].keywords]
            unique[key].keywords.extend(extra)
        else:
            unique[key] = t
    topics = list(unique.values())
    if not topics:
        raise AnalysisError('Tidak ada bab yang terbaca. Tulis satu bab per baris, misalnya "Integral Lipat".')
    if len(topics) > MAX_TOPICS:
        raise AnalysisError(f"Terlalu banyak bab ({len(topics)}). Maksimal {MAX_TOPICS} per analisis.")
    for i, t in enumerate(topics):
        t.id = f"t{i}"
    return topics


# ------------------------------------------------------------------ helper statistik
def _slope(ys: Sequence[float]) -> float:
    n = len(ys)
    if n < 2:
        return 0.0
    xs = np.arange(n, dtype=float)
    ys_a = np.asarray(ys, dtype=float)
    xm, ym = xs.mean(), float(ys_a.mean())
    denom = float(((xs - xm) ** 2).sum())
    if denom == 0:
        return 0.0
    return float(((xs - xm) * (ys_a - ym)).sum() / denom)


def _normalize(d: Dict[str, float], keys: Sequence[str]) -> Dict[str, float]:
    total = sum(max(d.get(k, 0.0), 0.0) for k in keys)
    if total <= 0:
        return {k: 1.0 / len(keys) for k in keys}
    return {k: max(d.get(k, 0.0), 0.0) / total for k in keys}


# ------------------------------------------------------------------ analisis utama
def analyze(syllabus_raw: str, exams_in: Sequence[Tuple[str, str, Optional[int]]]) -> dict:
    """exams_in: daftar (label_berkas, teks, tahun_eksplisit_atau_None)."""
    topics = parse_syllabus(syllabus_raw)
    if not exams_in:
        raise AnalysisError("Belum ada berkas soal yang dikirim.")

    exams: List[Exam] = []
    warnings: List[str] = []
    for label, text, year in exams_in:
        qs = split_questions(text or "")
        if not qs:
            warnings.append(f"{label}: tidak ada butir soal terdeteksi, berkas dilewati.")
            continue
        y = year if year else detect_year(label, text)
        if not y:
            warnings.append(f"{label}: tahun tidak terdeteksi - tidak dipakai di deret waktu.")
        exams.append(Exam(year=int(y or 0), label=label, questions=qs))

    if not exams:
        raise AnalysisError(
            "Tidak ada soal terbaca. Pastikan berkas berisi teks asli (bukan hasil scan) "
            'dan soal bernomor seperti "1." atau "1)".'
        )
    if len(exams) > MAX_EXAMS:
        warnings.append(f"Hanya {MAX_EXAMS} berkas pertama yang dianalisis.")
        exams = exams[:MAX_EXAMS]

    # ---------- TF-IDF
    q_tokens: List[List[str]] = []
    q_text: List[str] = []
    q_meta: List[Tuple[str, int, float]] = []   # (label berkas, tahun, bobot)
    for e in exams:
        for q in e.questions:
            q_tokens.append(expand_bilingual(tokenize(q)))
            q_text.append(q)
            q_meta.append((e.label, e.year, question_weight(q)))

    empty_q = sum(1 for t in q_tokens if not t)
    if empty_q:
        warnings.append(f"{empty_q} butir soal tanpa kata kunci bermakna (hanya angka/simbol) diabaikan.")

    t_tokens = [expand_bilingual(t.doc_tokens()) for t in topics]
    blank_topics = [topics[i].name for i, tk in enumerate(t_tokens) if not tk]
    if blank_topics:
        warnings.append("Bab tanpa kata kunci bermakna: " + ", ".join(blank_topics[:5]))

    space = TfidfSpace(t_tokens + q_tokens, min_df=1)
    topic_mat = space.transform(t_tokens)
    q_mat = space.transform(q_tokens)
    sims = q_mat @ topic_mat.T if len(q_tokens) else np.zeros((0, len(topics)))

    # ---------- pemetaan soal ke bab
    per_year_weight: Dict[int, Dict[str, float]] = {}
    per_year_count: Dict[int, Dict[str, int]] = {}
    topic_terms: List[Dict[str, float]] = [{} for _ in topics]
    seq_by_file: Dict[str, List[str]] = {}
    assignments: List[dict] = []
    unmatched = 0

    for i, toks in enumerate(q_tokens):
        label, year, w = q_meta[i]
        per_year_weight.setdefault(year, {})
        per_year_count.setdefault(year, {})
        row = sims[i]
        best_j, best = -1, 0.0
        for j in range(len(topics)):
            if row[j] > best:
                best_j, best = j, float(row[j])
        if best_j < 0 or best < MATCH_THRESHOLD:
            unmatched += 1
            continue
        tid = topics[best_j].id
        per_year_weight[year][tid] = per_year_weight[year].get(tid, 0.0) + w
        per_year_count[year][tid] = per_year_count[year].get(tid, 0) + 1
        seq = seq_by_file.setdefault(label, [])
        if not seq or seq[-1] != tid:
            seq.append(tid)
        for tok in toks:
            if tok in space.vocab:
                topic_terms[best_j][tok] = topic_terms[best_j].get(tok, 0.0) + w
        assignments.append({
            "topic_id": tid,
            "topic": topics[best_j].name,
            "score": round(best, 3),
            "weight": w,
            "year": year,
            "file": label,
            "preview": re.sub(r"\s+", " ", q_text[i])[:170],
        })

    total_q = len(q_tokens)

    # Silabus dan soal bisa beda bahasa (RPS kampus sering berbahasa Inggris,
    # soal berbahasa Indonesia). Kasus ini bikin hampir semua soal tak terpetakan
    # dengan gejala yang mirip "kata kunci kurang" — pengguna perlu tahu bedanya.
    if total_q >= 5 and unmatched / total_q >= 0.5:
        syl_text = " ".join(f"{t.name} {' '.join(t.keywords)}" for t in topics).lower()
        en_markers = ("the ", " of ", "and ", "distribution", "random", "function",
                      "variable", "probability", "expectation", "moment")
        id_markers = ("yang ", "dan ", "dengan ", "distribusi", "peubah", "acak",
                      "fungsi", "peluang", "harapan", "nilai")
        syl_en = sum(m in syl_text for m in en_markers)
        syl_id = sum(m in syl_text for m in id_markers)
        q_texts = " ".join(q_text).lower()
        q_en = sum(m in q_texts for m in en_markers)
        q_id = sum(m in q_texts for m in id_markers)
        if (syl_en > syl_id) != (q_en > q_id):
            warnings.append(
                "Silabus dan bank soal tampaknya berbeda bahasa "
                f"(silabus lebih banyak {'Inggris' if syl_en > syl_id else 'Indonesia'}, "
                f"soal lebih banyak {'Inggris' if q_en > q_id else 'Indonesia'}). "
                "TF-IDF mencocokkan kata, bukan makna — samakan bahasanya atau "
                "tambahkan kata kunci padanan (mis. 'moment generating function, "
                "fungsi pembangkit momen')."
            )

    if unmatched:
        pct = round(100 * unmatched / max(total_q, 1))
        warnings.append(
            f"{unmatched} dari {total_q} butir soal ({pct}%) tidak mirip bab mana pun "
            "dan tidak dihitung. Tambahkan kata kunci teknis pada bab terkait."
        )
    if not assignments:
        raise AnalysisError(
            "Tidak ada soal yang cocok dengan bab silabus. Periksa daftar bab, "
            "atau tambahkan kata kunci yang memang muncul di soal."
        )

    years = sorted({y for y in per_year_weight if y > 0}) or [0]
    latest = max(years)
    ids = [t.id for t in topics]

    # ---------- deret porsi per tahun
    shares: Dict[str, List[float]] = {tid: [] for tid in ids}
    for y in years:
        bucket = per_year_weight.get(y, {})
        tot = sum(bucket.values())
        for tid in ids:
            shares[tid].append(bucket.get(tid, 0.0) / tot if tot else 0.0)

    # ---------- Markov: suksesi di dalam ujian + antar tahun
    trans: Dict[str, Dict[str, float]] = {tid: {} for tid in ids}
    for seq in seq_by_file.values():
        uniq = list(dict.fromkeys(seq))
        for a, b in zip(uniq, uniq[1:]):
            trans[a][b] = trans[a].get(b, 0.0) + 1.0
    year_top: Dict[int, List[str]] = {}
    for y in years:
        bucket = per_year_weight.get(y, {})
        if bucket:
            year_top[y] = [tid for tid, _ in sorted(bucket.items(), key=lambda kv: -kv[1])[:3]]
    ys = sorted(year_top)
    for y0, y1 in zip(ys, ys[1:]):
        for prev in year_top[y0]:
            for nxt in year_top[y1]:
                trans[prev][nxt] = trans[prev].get(nxt, 0.0) + 0.5

    markov: Dict[str, float] = {tid: 0.0 for tid in ids}
    last_bucket = per_year_weight.get(ys[-1], {}) if ys else {}
    last_tot = sum(last_bucket.values())
    if last_tot:
        for tid in ids:
            p = last_bucket.get(tid, 0.0) / last_tot
            markov[tid] += PERSISTENCE * p
            outs = trans.get(tid, {})
            out_tot = sum(outs.values())
            if out_tot:
                for nxt, c in outs.items():
                    markov[nxt] += (1 - PERSISTENCE) * p * (c / out_tot)
    markov = _normalize(markov, ids)

    # ---------- historis recency-weighted + Dirichlet smoothing
    hist_raw: Dict[str, float] = {}
    for tid in ids:
        acc = 0.0
        for y, s in zip(years, shares[tid]):
            acc += s * (RECENCY_DECAY ** max(latest - y, 0))
        hist_raw[tid] = acc
    hist = _normalize(hist_raw, ids)
    k = len(ids)
    hist = {tid: (hist[tid] + ALPHA / k) / (1 + ALPHA) for tid in ids}

    # ---------- tren linear per bab
    trend_raw: Dict[str, float] = {}
    slopes: Dict[str, float] = {}
    for tid in ids:
        s = shares[tid]
        sl = _slope(s) if len(s) >= 2 else 0.0
        slopes[tid] = sl
        trend_raw[tid] = max((s[-1] if s else 0.0) + sl * 0.7, 0.0)
    trend = _normalize(trend_raw, ids)

    # ---------- gabungan
    combined = {tid: 0.46 * markov[tid] + 0.34 * hist[tid] + 0.20 * trend[tid] for tid in ids}
    final = _normalize(combined, ids)

    # ---------- keluaran per bab
    results = []
    for j, t in enumerate(topics):
        tid = t.id
        appeared = [y for y in years if y > 0 and per_year_weight.get(y, {}).get(tid, 0) > 0]
        known_years = [y for y in years if y > 0]
        last_seen = max(appeared) if appeared else None
        terms = sorted(topic_terms[j].items(), key=lambda kv: -kv[1])[:6]
        sl = slopes[tid]
        p = final[tid]
        # Sinyal harus konsisten dengan arah tren: bab bertren turun tidak boleh
        # dilabeli "stabil" hanya karena peluangnya masih di atas 9%.
        signal = (
            "hot" if p >= 0.12 and sl > 0.02 else
            "rising" if sl > 0.02 else
            "cooling" if sl < -0.02 else
            "stable"
        )
        results.append({
            "id": tid,
            "name": t.name,
            "keywords": t.keywords[:8],
            "probability": round(p, 4),
            "share_last_exam": round(shares[tid][-1] if shares[tid] else 0.0, 4),
            "share_series": [round(v, 4) for v in shares[tid]],
            "trend": round(sl, 4),
            "support_years": len(appeared),
            "coverage": round(len(appeared) / len(known_years), 3) if known_years else 0.0,
            "appeared_in": appeared,
            "last_seen": last_seen,
            "gap_years": (latest - last_seen) if last_seen else None,
            "questions_total": sum(per_year_count.get(y, {}).get(tid, 0) for y in years),
            "evidence_terms": [{"term": term, "weight": round(v, 1)} for term, v in terms],
            "signal": signal,
        })
    results.sort(key=lambda r: (-r["probability"], r["name"]))
    for i, r in enumerate(results, start=1):
        r["rank"] = i
        r["priority"] = (
            "Wajib" if i <= 3 else
            "Prioritas" if i <= 6 else
            "Pelengkap" if r["probability"] > 0.02 else
            "Rendah"
        )

    avg_q = len(assignments) / max(len({e.label for e in exams}), 1)
    uncovered = [r["name"] for r in results if r["probability"] <= 0.02][:8]

    global_terms: Dict[str, float] = {}
    for r in results:
        for e in r["evidence_terms"]:
            global_terms[e["term"]] = global_terms.get(e["term"], 0.0) + e["weight"]
    top_terms = sorted(global_terms.items(), key=lambda kv: -kv[1])[:12]

    return {
        "meta": {
            "topics": len(topics),
            "exams": len({e.label for e in exams}),
            "questions_detected": total_q,
            "questions_matched": len(assignments),
            "match_rate": round(len(assignments) / max(total_q, 1), 3),
            "years": [y for y in years if y > 0],
            "avg_questions_per_exam": round(avg_q, 1),
            "engine": "tfidf-cosine + markov-1 + linear-trend",
            "weights": {"markov": 0.46, "historical": 0.34, "trend": 0.20},
            "params": {
                "match_threshold": MATCH_THRESHOLD,
                "recency_decay": RECENCY_DECAY,
                "persistence": PERSISTENCE,
                "dirichlet_alpha": ALPHA,
            },
        },
        "topics": results,
        "topics": results,
        "matrix": {
            "years": years,
            "rows": [
                {"id": r["id"], "name": r["name"], "values": r["share_series"]} for r in results
            ],
            "counts": [
                {"id": r["id"], "name": r["name"],
                 "values": [per_year_count.get(y, {}).get(r["id"], 0) for y in years]}
                for r in results
            ],
        },
        "markov": {
            "topics": [{"id": t.id, "name": t.name} for t in topics],
            "transitions": [
                {"from": a, "to": b, "prob": round(c / max(sum(trans[a].values()), 1e-9), 3)}
                for a in ids
                for b, c in sorted(trans[a].items(), key=lambda kv: -kv[1])[:3]
            ],
            "persistence": PERSISTENCE,
        },
        "assignments": sorted(assignments, key=lambda a: (a["year"], -a["score"]))[:400],
        "top_terms": [{"term": t, "weight": round(w, 1)} for t, w in top_terms],
        "exams": [{"file": e.label, "year": e.year, "questions": len(e.questions)} for e in exams],
        "warnings": warnings,
        "uncovered_topics": uncovered,
        "study_plan": _study_plan(results, avg_q),
    }


def _study_plan(results: List[dict], avg_q: float) -> dict:
    top = [r for r in results if r["rank"] <= 6]
    total = sum(r["probability"] for r in top) or 1.0
    blocks = []
    for r in top:
        blocks.append({
            "topic": r["name"],
            "share_of_study_time": round(r["probability"] / total, 3),
            "expected_questions": round(r["probability"] * avg_q, 1),
            "reason": (
                f"{int(round(r['probability'] * 100))}% peluang muncul - tren "
                + ("naik" if r["trend"] > 0.005 else "turun" if r["trend"] < -0.005 else "stabil")
                + f" - hadir di {r['support_years']} ujian"
            ),
        })
    return {
        "hours_budget": 20,
        "blocks": blocks,
        "note": "Alokasi jam = porsi peluang topik x 20 jam. Sesuaikan dengan bobot resmi soal dosen.",
    }
