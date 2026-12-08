import PgBoss from "pg-boss";
import { getPool } from "../db/pool.js";
import { stripExifAndMakeThumbnail } from "../services/imageService.js";
import { downloadObjectBuffer, uploadObjectBuffer } from "../services/storageService.js";
import { generatePhotoCaption } from "../services/visionService.js";

export const INGEST_QUEUE = "photo-ingest";

let boss: PgBoss | null = null;

async function embedImageBuffer(imageBuffer: Buffer): Promise<{ embedding: number[]; modelVersion: string }> {
  const embedderUrl = process.env.EMBEDDER_URL || "http://localhost:8000";
  const res = await fetch(`${embedderUrl}/embed-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_base64: imageBuffer.toString("base64") }),
  });

  if (!res.ok) {
    throw new Error(`Embedder error (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as { embedding: number[]; model_version: string };
  return { embedding: data.embedding, modelVersion: data.model_version };
}

export async function processPhotoById(photoId: number): Promise<void> {
  const pool = getPool();
  await pool.query(`UPDATE photos SET status = 'processing', error = NULL WHERE id = $1`, [photoId]);

  try {
    const rowRes = await pool.query<{ object_key: string; user_id: number }>(
      `SELECT object_key, user_id FROM photos WHERE id = $1`,
      [photoId]
    );
    const photo = rowRes.rows[0];
    if (!photo) return;

    const rawBuffer = await downloadObjectBuffer(photo.object_key);
    const { cleanBuffer, thumbBuffer } = await stripExifAndMakeThumbnail(rawBuffer);

    const thumbKey = `thumbs/${photo.user_id}/${photoId}.jpg`;
    await uploadObjectBuffer(photo.object_key, cleanBuffer, "image/jpeg");
    await uploadObjectBuffer(thumbKey, thumbBuffer, "image/jpeg");

    const [{ caption, tags }, { embedding, modelVersion }] = await Promise.all([
      generatePhotoCaption(cleanBuffer),
      embedImageBuffer(cleanBuffer),
    ]);

    const vectorLiteral = `[${embedding.join(",")}]`;
    await pool.query(
      `INSERT INTO photo_embeddings (photo_id, embedding, model_version)
       VALUES ($1, $2::vector, $3)
       ON CONFLICT (photo_id) DO UPDATE
       SET embedding = EXCLUDED.embedding, model_version = EXCLUDED.model_version`,
      [photoId, vectorLiteral, modelVersion]
    );

    await pool.query(
      `UPDATE photos
       SET status = 'done', thumb_key = $2, caption = $3, tags = $4, error = NULL
       WHERE id = $1`,
      [photoId, thumbKey, caption, tags]
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await pool.query(`UPDATE photos SET status = 'failed', error = $2 WHERE id = $1`, [
      photoId,
      msg.slice(0, 500),
    ]);
    throw err;
  }
}

export async function startIngestWorker(): Promise<PgBoss> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to start pg-boss");
  }

  boss = new PgBoss({ connectionString });
  await boss.start();
  await boss.createQueue(INGEST_QUEUE);

  await boss.work<{ photoId: number }>(INGEST_QUEUE, async (jobs) => {
    for (const job of jobs) {
      await processPhotoById(job.data.photoId);
    }
  });

  return boss;
}

export async function enqueuePhotoIngest(photoId: number): Promise<void> {
  if (!boss) {
    throw new Error("Ingest worker is not started");
  }
  await boss.send(
    INGEST_QUEUE,
    { photoId },
    {
      singletonKey: `photo-${photoId}`,
      retryLimit: 3,
      retryBackoff: true,
    }
  );
}
