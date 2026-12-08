import json
import math
from pathlib import Path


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


if __name__ == "__main__":
    queries_path = Path(__file__).parent / "queries.json"
    queries = json.loads(queries_path.read_text(encoding="utf-8"))
    print(f"Loaded {len(queries)} evaluation queries. Add pooled judgments.json to score systems.")
