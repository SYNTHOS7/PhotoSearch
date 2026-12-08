# PhotoSearch — Natural-Language Photo Search with Async AI Pipeline

Search personal or team photo libraries using plain English, powered by **CLIP image/text embeddings**, **Vision LLM captions**, **`pgvector`**, **Reciprocal Rank Fusion (RRF)**, and **`pg-boss`** background jobs.

## Architecture

* **Frontend (`apps/web`):** React 19, TypeScript, Vite — Auth, direct-to-storage signed uploads, live status polling (`queued` → `processing` → `done` / `failed`), search, and **Find Similar**.
* **API & Worker (`apps/api`):** Express, TypeScript, `pg-boss`, `sharp` (EXIF/GPS stripping + thumbnails), `Zod`, S3/R2 signed URLs.
* **Embedding Service (`services/embedder`):** Python FastAPI + `openai/clip-vit-base-patch32` Dockerized for Hugging Face Spaces.
* **Database:** PostgreSQL + `pgvector` (`HNSW` vector index + `GIN` `tsvector` full-text index).

## Quick Start

```bash
npm install
cp .env.example .env
npm run db:setup
npm run dev:api
npm run dev:web
```

Start the Python CLIP service locally:
```bash
cd services/embedder
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8000
```
