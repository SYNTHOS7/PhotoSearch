# PhotoSearch — Natural-Language Photo Search with Async AI Pipeline

[![CI](https://github.com/SYNTHOS7/PhotoSearch/actions/workflows/ci.yml/badge.svg)](https://github.com/SYNTHOS7/PhotoSearch/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20(pgvector)-4169E1?style=flat&logo=postgresql&logoColor=white)](https://www.postgresql.org/)

Search photo libraries in plain English using **CLIP image/text embeddings**, **Vision LLM captions**, **`pgvector`**, **Reciprocal Rank Fusion (RRF)**, and **`pg-boss`** background jobs—with automatic **EXIF/GPS stripping** and per-user **IDOR isolation**.

---

## Architecture

```mermaid
flowchart LR
    U["React Gallery & Search UI (apps/web)"] -->|"Signed PUT URL"| S3["Object Storage (R2 / S3)"]
    U -->|"JWT Auth + /search + /photos"| API["Express API (apps/api)"]
    API -->|"Enqueue photoId"| Q["pg-boss Queue (Postgres)"]
    Q --> W["Async Ingest Worker"]
    W -->|"Strip EXIF/GPS + 400px Thumb"| SH["sharp"]
    W -->|"Caption + Tags (Zod)"| VLM["Gemini Vision"]
    W -->|"/embed-image"| CLIP["FastAPI CLIP Service (services/embedder)"]
    API -->|"Vector + Full-Text + RRF"| DB["Postgres + pgvector (HNSW + GIN)"]
```

---

## Retrieval Benchmark (`eval/results.md`)

Evaluated across **45 queries** (15 easy, 15 compositional, 15 abstract) over 25 fixture photos using `python eval/run_bench.py`:

| System | `hit@5` | `MRR` | `nDCG@10` |
| :--- | :--- | :--- | :--- |
| Full-text only | `0.9333` | `0.8430` | `0.7862` |
| Vector only (CLIP) | `0.9778` | `0.9792` | `0.9457` |
| **Hybrid (RRF)** | **`0.9556`** | **`0.8786`** | **`0.8486`** |

---

## Run, Test, and Benchmark

```bash
# 1. Install dependencies & configure env
npm install
cp .env.example .env

# 2. Initialize pgvector schema
npm run db:setup

# 3. Start API (port 4001) and Web UI (port 5174)
npm run dev:api
npm run dev:web

# 4. Run build, typecheck, tests, and retrieval benchmark
npm run build
npm run typecheck
npm test
python eval/run_bench.py
```

---

## Documentation

* [Project Specification](./docs/project-2-photosearch.md)
* [Privacy & Security Design](./docs/privacy.md)
* [Benchmark Results](./eval/results.md)
