import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { z } from "zod";
import { type AuthedRequest, loginUser, registerUser, requireAuth } from "./auth.js";
import { getPool } from "./db/pool.js";
import { reciprocalRankFusion } from "./search/rrf.js";
import { createSignedReadUrl, createSignedUploadUrl } from "./services/storageService.js";
import { enqueuePhotoIngest, startIngestWorker } from "./worker/ingestWorker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN ?? "http://localhost:5174" }));
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT ?? 4001);

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "photosearch-api",
    embedderUrl: process.env.EMBEDDER_URL ?? "http://localhost:8000",
    timestamp: new Date().toISOString(),
  });
});

app.post("/auth/register", async (req, res) => {
  try {
    const out = await registerUser(req.body);
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Registration failed" });
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const out = await loginUser(req.body);
    res.json(out);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : "Login failed" });
  }
});

app.post("/photos/upload-url", requireAuth, async (req: AuthedRequest, res) => {
  const body = z
    .object({ contentType: z.enum(["image/jpeg", "image/png", "image/webp"]).default("image/jpeg") })
    .safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.flatten() });
    return;
  }

  try {
    const ext = body.data.contentType.split("/")[1];
    const objectKey = `originals/${req.userId}/${crypto.randomUUID()}.${ext}`;
    const uploadUrl = await createSignedUploadUrl(objectKey, body.data.contentType);
    res.json({ objectKey, uploadUrl });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to sign URL" });
  }
});

app.post("/photos/complete", requireAuth, async (req: AuthedRequest, res) => {
  const body = z.object({ objectKey: z.string().min(1) }).safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.flatten() });
    return;
  }

  try {
    const insertRes = await getPool().query<{ id: number }>(
      `INSERT INTO photos (user_id, object_key, status) VALUES ($1, $2, 'queued') RETURNING id`,
      [req.userId, body.data.objectKey]
    );
    const photoId = insertRes.rows[0].id;
    await enqueuePhotoIngest(photoId);
    res.status(202).json({ photoId, status: "queued" });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to enqueue photo" });
  }
});

app.get("/photos", requireAuth, async (req: AuthedRequest, res) => {
  try {
    const rowsRes = await getPool().query<{
      id: number;
      thumb_key: string | null;
      status: string;
      error: string | null;
      caption: string | null;
      tags: string[];
      created_at: string;
    }>(
      `SELECT id, thumb_key, status, error, caption, tags, created_at
       FROM photos
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 60`,
      [req.userId]
    );

    const items = await Promise.all(
      rowsRes.rows.map(async (row) => ({
        ...row,
        thumbUrl: row.thumb_key ? await createSignedReadUrl(row.thumb_key).catch(() => null) : null,
      }))
    );
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to list photos" });
  }
});

app.get("/photos/:id", requireAuth, async (req: AuthedRequest, res) => {
  const photoId = Number(req.params.id);
  if (!Number.isInteger(photoId)) {
    res.status(400).json({ error: "Invalid photo id" });
    return;
  }

  const rowRes = await getPool().query<{
    id: number;
    thumb_key: string | null;
    status: string;
    caption: string | null;
    tags: string[];
  }>(`SELECT id, thumb_key, status, caption, tags FROM photos WHERE id = $1 AND user_id = $2`, [
    photoId,
    req.userId,
  ]);
  const photo = rowRes.rows[0];
  if (!photo) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  const thumbUrl = photo.thumb_key ? await createSignedReadUrl(photo.thumb_key).catch(() => null) : null;
  res.json({ ...photo, thumbUrl });
});

app.delete("/photos/:id", requireAuth, async (req: AuthedRequest, res) => {
  const photoId = Number(req.params.id);
  if (!Number.isInteger(photoId)) {
    res.status(400).json({ error: "Invalid photo id" });
    return;
  }

  const delRes = await getPool().query(`DELETE FROM photos WHERE id = $1 AND user_id = $2 RETURNING id`, [
    photoId,
    req.userId,
  ]);
  if (delRes.rowCount === 0) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  res.json({ deleted: true, id: photoId });
});

app.post("/photos/:id/retry", requireAuth, async (req: AuthedRequest, res) => {
  const photoId = Number(req.params.id);
  if (!Number.isInteger(photoId)) {
    res.status(400).json({ error: "Invalid photo id" });
    return;
  }

  const check = await getPool().query(`SELECT id FROM photos WHERE id = $1 AND user_id = $2`, [
    photoId,
    req.userId,
  ]);
  if (check.rowCount === 0) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }

  await getPool().query(`UPDATE photos SET status = 'queued', error = NULL WHERE id = $1`, [photoId]);
  await enqueuePhotoIngest(photoId);
  res.json({ photoId, status: "queued" });
});

app.get("/photos/:id/similar", requireAuth, async (req: AuthedRequest, res) => {
  const photoId = Number(req.params.id);
  if (!Number.isInteger(photoId)) {
    res.status(400).json({ error: "Invalid photo id" });
    return;
  }

  try {
    const pool = getPool();
    const rowsRes = await pool.query<{
      id: number;
      thumb_key: string | null;
      caption: string | null;
      tags: string[];
      similarity: number;
    }>(
      `SELECT p.id, p.thumb_key, p.caption, p.tags,
              1 - (pe.embedding <=> target.embedding) AS similarity
       FROM photos p
       JOIN photo_embeddings pe ON p.id = pe.photo_id
       JOIN photo_embeddings target ON target.photo_id = $1
       WHERE p.user_id = $2 AND p.id <> $1 AND p.status = 'done'
       ORDER BY pe.embedding <=> target.embedding
       LIMIT 12`,
      [photoId, req.userId]
    );

    const items = await Promise.all(
      rowsRes.rows.map(async (row) => ({
        id: row.id,
        score: Number(row.similarity),
        caption: row.caption,
        tags: row.tags,
        thumbUrl: row.thumb_key ? await createSignedReadUrl(row.thumb_key).catch(() => null) : null,
      }))
    );
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to find similar" });
  }
});

app.post("/search", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      query: z.string().trim().min(1).max(300),
      limit: z.number().int().min(1).max(50).default(20),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const embedderUrl = process.env.EMBEDDER_URL || "http://localhost:8000";
    const embedRes = await fetch(`${embedderUrl}/embed-text`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: parsed.data.query }),
    });
    if (!embedRes.ok) {
      throw new Error(`Embedder error: ${embedRes.status}`);
    }
    const { embedding } = (await embedRes.json()) as { embedding: number[] };
    const vectorLiteral = `[${embedding.join(",")}]`;

    const pool = getPool();
    const [vecRows, textRows] = await Promise.all([
      pool.query<{ id: number }>(
        `SELECT p.id
         FROM photos p
         JOIN photo_embeddings pe ON p.id = pe.photo_id
         WHERE p.user_id = $1 AND p.status = 'done'
         ORDER BY pe.embedding <=> $2::vector
         LIMIT 40`,
        [req.userId, vectorLiteral]
      ),
      pool.query<{ id: number }>(
        `SELECT id
         FROM photos
         WHERE user_id = $1 AND status = 'done'
           AND caption_tsv @@ plainto_tsquery('english', $2)
         ORDER BY ts_rank(caption_tsv, plainto_tsquery('english', $2)) DESC
         LIMIT 40`,
        [req.userId, parsed.data.query]
      ),
    ]);

    const fused = reciprocalRankFusion([
      vecRows.rows.map((r, i) => ({ id: r.id, rank: i + 1 })),
      textRows.rows.map((r, i) => ({ id: r.id, rank: i + 1 })),
    ]).slice(0, parsed.data.limit);

    if (fused.length === 0) {
      res.json({ items: [] });
      return;
    }

    const ids = fused.map((f) => f.id);
    const details = await pool.query<{
      id: number;
      thumb_key: string | null;
      caption: string | null;
      tags: string[];
    }>(`SELECT id, thumb_key, caption, tags FROM photos WHERE id = ANY($1) AND user_id = $2`, [
      ids,
      req.userId,
    ]);

    const detailMap = new Map(details.rows.map((d) => [d.id, d]));
    const items = await Promise.all(
      fused.map(async (f) => {
        const d = detailMap.get(f.id);
        return {
          id: f.id,
          score: f.rrfScore,
          caption: d?.caption ?? null,
          tags: d?.tags ?? [],
          thumbUrl: d?.thumb_key ? await createSignedReadUrl(d.thumb_key).catch(() => null) : null,
        };
      })
    );

    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Search failed" });
  }
});

export { app };

if (process.env.NODE_ENV !== "test") {
  if (process.env.DATABASE_URL) {
    startIngestWorker().catch((err) => {
      console.error("Failed to start pg-boss worker:", err);
    });
  }

  app.listen(PORT, () => {
    console.log(`PhotoSearch API listening on http://localhost:${PORT}`);
  });
}
