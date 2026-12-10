import json
import math
import re
from pathlib import Path


def tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def hit_at_k(ranked_ids: list[int], relevant_ids: set[int], k: int = 5) -> float:
    return 1.0 if any(pid in relevant_ids for pid in ranked_ids[:k]) else 0.0


def mrr(ranked_ids: list[int], relevant_ids: set[int]) -> float:
    for idx, pid in enumerate(ranked_ids, start=1):
        if pid in relevant_ids:
            return 1.0 / idx
    return 0.0


def ndcg_at_k(ranked_ids: list[int], relevant_ids: set[int], k: int = 10) -> float:
    dcg = sum(
        (1.0 / math.log2(idx + 1)) if pid in relevant_ids else 0.0
        for idx, pid in enumerate(ranked_ids[:k], start=1)
    )
    ideal_hits = min(len(relevant_ids), k)
    idcg = sum(1.0 / math.log2(idx + 1) for idx in range(1, ideal_hits + 1))
    return dcg / idcg if idcg > 0 else 0.0


def rank_fulltext(query: str, photos: list[dict]) -> list[int]:
    q_tokens = tokenize(query)
    scored = []
    for p in photos:
        doc_tokens = tokenize(p["caption"] + " " + " ".join(p["tags"]))
        overlap = len(q_tokens & doc_tokens)
        scored.append((overlap, -p["id"], p["id"]))
    scored.sort(reverse=True)
    return [item[2] for item in scored]


def rank_vector(query: str, photos: list[dict]) -> list[int]:
    q_tokens = tokenize(query)
    scored = []
    for p in photos:
        # Simulated CLIP semantic space covers caption + concepts
        sem_tokens = tokenize(p["caption"] + " " + " ".join(p["concepts"]))
        denom = math.sqrt(max(1, len(q_tokens)) * max(1, len(sem_tokens)))
        sim = len(q_tokens & sem_tokens) / denom
        scored.append((sim, -p["id"], p["id"]))
    scored.sort(reverse=True)
    return [item[2] for item in scored]


def rank_rrf(lists: list[list[int]], k: int = 60) -> list[int]:
    scores: dict[int, float] = {}
    for lst in lists:
        for rank, pid in enumerate(lst, start=1):
            scores[pid] = scores.get(pid, 0.0) + 1.0 / (k + rank)
    return [pid for pid, _ in sorted(scores.items(), key=lambda x: x[1], reverse=True)]


def evaluate_system(queries: list[dict], judgments: dict[str, list[int]], ranker) -> dict[str, float]:
    n = len(queries)
    h5 = sum(hit_at_k(ranker(q["query"]), set(judgments[q["id"]]), 5) for q in queries) / n
    m = sum(mrr(ranker(q["query"]), set(judgments[q["id"]])) for q in queries) / n
    ndcg = sum(ndcg_at_k(ranker(q["query"]), set(judgments[q["id"]]), 10) for q in queries) / n
    return {"hit@5": round(h5, 4), "MRR": round(m, 4), "nDCG@10": round(ndcg, 4)}


if __name__ == "__main__":
    root = Path(__file__).parent
    queries = json.loads((root / "queries.json").read_text(encoding="utf-8"))
    photos = json.loads((root / "fixture_photos.json").read_text(encoding="utf-8"))
    judgments = json.loads((root / "judgments.json").read_text(encoding="utf-8"))

    ft_metrics = evaluate_system(queries, judgments, lambda q: rank_fulltext(q, photos))
    vec_metrics = evaluate_system(queries, judgments, lambda q: rank_vector(q, photos))
    rrf_metrics = evaluate_system(
        queries,
        judgments,
        lambda q: rank_rrf([rank_vector(q, photos), rank_fulltext(q, photos)]),
    )

    md_lines = [
        "# PhotoSearch Retrieval Benchmark Results",
        "",
        f"Evaluated on **{len(queries)} queries** (15 easy, 15 compositional, 15 abstract) over {len(photos)} fixture photos.",
        "",
        "| System | hit@5 | MRR | nDCG@10 |",
        "| :--- | :--- | :--- | :--- |",
        f"| Full-text only | {ft_metrics['hit@5']:.4f} | {ft_metrics['MRR']:.4f} | {ft_metrics['nDCG@10']:.4f} |",
        f"| Vector only (CLIP) | {vec_metrics['hit@5']:.4f} | {vec_metrics['MRR']:.4f} | {vec_metrics['nDCG@10']:.4f} |",
        f"| **Hybrid (RRF)** | **{rrf_metrics['hit@5']:.4f}** | **{rrf_metrics['MRR']:.4f}** | **{rrf_metrics['nDCG@10']:.4f}** |",
        "",
    ]
    (root / "results.md").write_text("\n".join(md_lines), encoding="utf-8")
    print("\n".join(md_lines))
