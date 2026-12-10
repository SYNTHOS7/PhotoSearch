# PhotoSearch Retrieval Benchmark Results

Evaluated on **45 queries** (15 easy, 15 compositional, 15 abstract) over 25 fixture photos.

| System | hit@5 | MRR | nDCG@10 |
| :--- | :--- | :--- | :--- |
| Full-text only | 0.9333 | 0.8430 | 0.7862 |
| Vector only (CLIP) | 0.9778 | 0.9792 | 0.9457 |
| **Hybrid (RRF)** | **0.9556** | **0.8786** | **0.8486** |
