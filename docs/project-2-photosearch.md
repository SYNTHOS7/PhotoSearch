# Project 2: PhotoSearch — Natural-Language Photo Search with an Async AI Pipeline

**Level:** Medium | **Time:** 2-3 weeks | **Order:** 2 of 3 (introduces embeddings, pgvector, hybrid search, background jobs, object storage, and a first Python/PyTorch/Docker service, all reused in Project 3)

> Free-tier limits and pricing change often. Verify every service's current limits before you commit to it.

---

## 1. Problem, target user, why it matters

**Problem.** People have thousands of photos and cannot find "the whiteboard from the hackathon" or "a red scooter near a beach." Photos have no text, so keyword search fails.

**Target user.**
- A student, photographer, or small team with a large photo library.
- Someone who remembers *what* was in a photo but not *when* or *what it was named*.

**Why it matters.** Semantic search over media is a core product feature (Google Photos, Apple Photos, DAM tools). The engineering questions are real:
- Which retrieval method works best: captions, image embeddings, or a hybrid?
- How do you process uploads asynchronously without losing or duplicating work?
- How do you handle private photos responsibly?

**What a hiring manager should see.** You can build an async pipeline, run a model in a separate service, compare retrieval methods with numbers, and think about privacy.

---

## 2. Features

### MVP (must ship)
- Sign up and log in.
- Upload photos directly to object storage (signed upload URLs).
- Upload returns immediately; a background job processes each photo.
- Processing steps: resize/thumbnail, **strip EXIF (GPS and camera data)**, generate caption + tags with a vision model, compute an image embedding.
- Processing status per photo: `queued`, `processing`, `done`, `failed` (with reason and a retry button).
- Natural-language search returning ranked results.
- Filters: tags and date range.
- "Find similar" on any photo.
- Benchmark script that compares caption-only, embedding-only, and hybrid retrieval.

### Stretch
- Near-duplicate grouping.
- LLM reranking of the top 20 results.
- Search-term highlighting in captions.
- Bulk ZIP upload.
- Auto-suggested albums (clustering).
- Simple "why this result" explanation panel.

### Explicitly out of scope
- Face recognition (privacy risk, legal complexity).
- Video.
- Public sharing links (optional only if you add expiry and clear consent).

---

## 3. Tech stack (one-line reason each)

| Tool | Why |
|---|---|
| React + TypeScript | Your React skills plus TypeScript; gallery and search UI. |
| Express + TypeScript API | Auth, signed URLs, search endpoints, job orchestration. |
| Cloudflare R2 or Supabase Storage | Free object storage; signed URLs keep large files off your server. |
| Postgres + pgvector + full-text search (Neon) | Vectors, captions, and metadata in one DB; same setup as Project 3. |
| pg-boss | Background jobs, retries, and backoff without needing Redis. |
| Python FastAPI embedding service (CLIP) on Hugging Face Spaces (Docker SDK) | Keeps the model off your small API server; gives you first PyTorch and Docker exposure. |
| Sharp (Node) | Fast image resize and metadata stripping. |
| Gemini free tier (vision) behind an adapter | Captions and tags; swap providers when limits hit. |
| Zod | Validates caption/tag JSON from the LLM. |
| Vitest + Python eval script | Unit tests and the retrieval benchmark. |

**Why a separate embedding service:** CLIP needs more memory than a free web instance comfortably gives you. Isolating it also teaches service boundaries.

---

## 4. Architecture (components and data flow)

### Components
1. **Web app (React):** gallery, upload, search, status badges.
2. **API (Express):** auth, signed URLs, photo records, search, job enqueueing.
3. **Object storage:** originals (private), thumbnails, stripped copies.
4. **Postgres:** `users`, `photos`, `photo_embeddings`, job tables (pg-boss).
5. **Worker (in the API process on free tier):** runs pipeline steps.
6. **Embedding service (FastAPI + CLIP):** `/embed-image`, `/embed-text`.
7. **Vision LLM adapter:** returns `{caption, tags}`.

### Ingestion flow
```
Browser requests signed upload URL from API
  -> Browser uploads file directly to object storage
  -> Browser calls POST /photos/complete {object_key}
  -> API inserts photos row (status=queued) and enqueues job keyed by photo_id
  -> Worker:
       1. download image
       2. resize -> thumbnail; strip EXIF/GPS -> save clean copy
       3. vision LLM -> {caption, tags}; Zod validate (retry on invalid JSON)
       4. embedding service -> image vector
       5. write caption, tags, tsvector, vector; status=done
  -> On failure: retry with backoff; after max attempts status=failed + reason
```

### Search flow
```
Query text
  -> embedding service /embed-text (same CLIP model => shared space with images)
  -> Vector search: top K by cosine similarity over image embeddings
  -> Full-text search: top K over captions + tags
  -> Merge both ranked lists with Reciprocal Rank Fusion (RRF)
  -> Apply filters (tags, date) in SQL
  -> Return thumbnails (signed URLs) + scores
```

### Idempotency rule
Every pipeline step is keyed by `photo_id` and can be re-run safely. A retry or crash must never create duplicate rows or leave a photo stuck.

### Table sketch (no full code)
- `users(id, email, password_hash, created_at)`
- `photos(id, user_id, object_key, thumb_key, status, error, caption, tags[], taken_at, created_at, caption_tsv)`
- `photo_embeddings(photo_id, embedding vector(512), model_version)`
- Indexes: vector index on embeddings, GIN on `caption_tsv`, B-tree on `(user_id, created_at)`.

---

## 5. Data sources (free/public)

| Source | Use | Note |
|---|---|---|
| **Your own 150-200 photos** | Core test library | Most original; do NOT commit to a public repo |
| COCO val subset (150-300 images with captions) | Fill library to 300-500 images | Check license and terms before using or redistributing |
| Open Images or Unsplash subsets | Alternatives for variety | Each has its own terms; read them |

**Privacy rules for your own data**
- Keep personal photos out of Git (use `.gitignore`).
- Make a separate **demo library** of images you have the rights to share.
- Remove EXIF before storing or displaying anything.

---

## 6. Evaluation: metrics, tests, proof

### Gold set (with pooling)
Write **50 queries**:
- ~20 easy ("dog on grass")
- ~20 compositional ("two people at a laptop")
- ~10 abstract ("something cozy", "a crowded place")

Labeling every image for every query is too slow, so use **pooling**:
1. Run all systems (caption-only, embedding-only, hybrid) on each query.
2. Merge each system's top 10 into one pool.
3. Judge only pooled images as relevant / not relevant.
4. State this method clearly in the README (it is a known IR technique and slightly favors systems you pooled).

### Retrieval metrics
- **hit@5** (is any relevant image in the top 5?)
- **MRR** (how high is the first relevant image?)
- **nDCG@10** (quality of the whole top-10 ranking)

| System | hit@5 | MRR | nDCG@10 | p95 latency |
|---|---|---|---|---|
| Caption-only (full-text) | | | | |
| Embedding-only (CLIP) | | | | |
| Hybrid (RRF) | | | | |
| Hybrid + LLM rerank (stretch) | | | | |

Also report **fusion weight / K sensitivity** if you tune RRF.

### Caption quality
- Rate **50 captions** on a 1-3 scale (1 = wrong, 2 = acceptable, 3 = good).
- Report the **obvious-error rate** (hallucinated objects, wrong counts).

### Pipeline reliability
- Upload **200 photos**; report success rate, retries needed, and mean/p95 time per photo.
- **Crash test:** kill the worker mid-job; prove no photo is lost and none is processed twice.
- Invalid LLM JSON test: confirm retry and graceful failure.

### Latency and cost
- Search p50/p95.
- LLM calls and tokens per 1,000 photos.

### Automated tests
- EXIF/GPS is absent from stored files (check with an EXIF reader in a test).
- **IDOR test:** user A cannot read or search user B's photos.
- Signed URLs expire and cannot be reused indefinitely.
- Zod rejects malformed caption JSON.
- Pipeline steps are idempotent (run twice, same result).
- Search with filters returns only matching photos.

### How you prove it works
`npm run bench` (or `python eval/run.py`) reproduces the table. The README includes the pooled judgments file so others can inspect it.

---

## 7. Deployment plan (free tier)

| Part | Where |
|---|---|
| Frontend | Vercel or Cloudflare Pages |
| API + worker | Render free web service (worker shares the process: say so) |
| Embedding service | Hugging Face Spaces, CPU, Docker SDK |
| Database | Neon (pgvector enabled) |
| Object storage | Cloudflare R2 or Supabase Storage |
| Vision LLM | Gemini free tier |

**Notes**
- Cap library size per user (for example, 200 photos) to protect free quotas.
- Two cold starts can stack (API + embedding service): show a "waking up" state and document it.
- Keep originals private; use short-lived signed URLs for display.
- Add a per-user upload rate limit and file size/type limits (check magic bytes, not only extension).
- Pin the CLIP model version in the DB (`model_version`) so you can re-embed later.

---

## 8. Week-by-week milestones

### Week 1: Pipeline end to end for one photo
- Day 1: repo, auth, Neon DB, schema.
- Day 2: signed upload flow and basic gallery.
- Day 3: pg-boss job that downloads a photo, makes a thumbnail, strips EXIF. **Deploy hello-world.**
- Day 4: vision LLM adapter, Zod validation, caption and tags saved.
- Day 5: status UI (queued/processing/done/failed) and retry button.
- Day 6-7: upload 50 of your photos; fix failures; start the gold-query list.

### Week 2: Embeddings and search
- Day 8-9: FastAPI CLIP service in Docker, tested locally.
- Day 10: deploy the embedding service to Hugging Face Spaces; wire into the worker.
- Day 11: pgvector index, full-text index, search endpoint (vector-only and caption-only).
- Day 12: RRF hybrid, filters, "find similar."
- Day 13-14: write the 50 queries and pooled judgments; first benchmark table.

### Week 3: Prove, harden, polish
- Day 15-16: benchmark runner, results tables, caption-quality rating.
- Day 17: reliability tests (200 photos, crash test) and IDOR/EXIF tests.
- Day 18: failure UX, cold-start state, rate limits, library cap.
- Day 19: README, architecture diagram, demo recording.
- Day 20-21: stretch (LLM rerank or near-duplicates), resume bullets with real numbers.

**Buffer rule:** if behind, drop stretch features first. Never drop the benchmark or the reliability tests.

---

## 9. README outline with demo/screenshot plan

1. Title, one-line pitch, live demo link and sample library
2. Demo GIF (search "person writing on a whiteboard")
3. Problem and who it's for
4. **Results at a glance** (retrieval comparison table)
5. Architecture diagram (ingestion + search)
6. **Evaluation method** (gold set, pooling explained, metrics defined)
7. Pipeline reliability results (200-photo run, crash test)
8. **Privacy design** (EXIF stripping, per-user isolation, third-party vision API disclosure)
9. Run locally (Docker for the embedding service, environment variables)
10. Limitations
11. Next steps

### Screenshots/GIFs to capture
- Upload batch with status badges changing to done
- Query where hybrid beats both single methods (side by side)
- A failure case with explanation (honesty signal)
- Benchmark results table
- Test run (EXIF and IDOR tests passing)

---

## 10. Resume bullets (fill with your real numbers)

- Built a natural-language photo search app (React, Express, Postgres/pgvector, CLIP) over **[N]** images with an asynchronous pipeline (pg-boss) that processed **[N]** uploads at **[X]%** success after automatic retries.
- Improved hit@5 from **[A]%** (best single method) to **[B]%** using hybrid vector + full-text retrieval fused with reciprocal rank fusion, measured on **[N]** queries with pooled relevance judgments.
- Stripped EXIF/GPS on ingest and enforced per-user access with **[N]** automated authorization tests; deployed a Dockerized CLIP embedding service and the full stack on free tiers.

---

## 11. Five interview questions this prepares you for

1. **How can image and text embeddings be compared directly (CLIP)? Where does it break down?** (Contrastive training, shared space; weak on counting, OCR, fine attributes.)
2. **Why hybrid retrieval, and how did you prove it helps? What is RRF?** (Complementary failure modes; rank-based fusion avoids score-scale mismatch.)
3. **How did you build a gold set without labeling every image for every query?** (Pooling, its bias, how you disclosed it.)
4. **Uploads are slow and the vision API is rate-limited. How did you avoid lost or duplicate work?** (Queue, idempotency keyed by photo ID, retries with backoff, status tracking.)
5. **What privacy risks come with storing user photos and what did you do?** (EXIF/GPS, access control, signed URLs, third-party API disclosure, deletion.)

### Bonus prep
- What is an approximate nearest neighbor index (IVFFlat vs HNSW) and when does recall suffer?
- Why separate the model service from the API?

---

## 12. Known limitations to be honest about

- Gold set is small (about 300-500 images) and judged mostly by you, so numbers are indicative.
- Pooling can bias results toward the systems that contributed to the pool.
- CLIP is weak on counting, text in images, and fine-grained attributes.
- Vision-LLM captions can hallucinate details.
- Free-tier rate limits and storage cap library size and processing speed.
- Cold starts (API and embedding service) slow the first search.
- CPU inference on Hugging Face Spaces is slow for bulk uploads.
- Photos are sent to a third-party vision API; face recognition is deliberately excluded.

---

## Hardest part and how to approach it

**Hardest part: measuring retrieval quality honestly and keeping the async pipeline reliable.**

Approach:
1. Write the **gold queries and benchmark script before tuning** anything.
2. Change **one variable at a time** (caption prompt, fusion constant, K, embedding model) and record each result in a table.
3. Make **every pipeline step idempotent** and keyed by `photo_id`.
4. Test failure on purpose: kill the worker, return garbage JSON, time out the embedding service.
5. Record the pooling method and your rating rubric so results are reproducible.

---

## Definition of done checklist

- [ ] Live demo with a shareable demo library
- [ ] Async pipeline with visible statuses and retry
- [ ] Embedding service containerized and deployed
- [ ] 50 gold queries with pooled judgments committed
- [ ] Retrieval comparison table (3 systems minimum)
- [ ] Reliability run (200 photos) and crash test documented
- [ ] EXIF and IDOR tests passing
- [ ] README with diagram, GIF, privacy section, honest limitations
- [ ] Resume bullets filled with real numbers

## Suggested folder structure

```
photosearch/
  apps/
    web/              # React frontend
    api/              # Express API + worker
  services/
    embedder/         # FastAPI + CLIP, Dockerfile
  eval/
    queries.json
    judgments.json
    run_bench.py
  docs/
    architecture.md
    results.md
    privacy.md
  README.md
```
