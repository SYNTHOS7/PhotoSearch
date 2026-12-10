import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

const queries: Array<{ sql: string; params: unknown[] }> = [];

vi.mock("../db/pool.js", () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes("SELECT object_key, user_id")) {
        return { rows: [{ object_key: "originals/1/test.jpg", user_id: 1 }] };
      }
      return { rows: [] };
    }),
  }),
}));

vi.mock("../services/storageService.js", async () => {
  const sampleJpg = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .jpeg()
    .toBuffer();
  return {
    downloadObjectBuffer: vi.fn(async () => sampleJpg),
    uploadObjectBuffer: vi.fn(async () => undefined),
  };
});

vi.mock("../services/visionService.js", () => ({
  generatePhotoCaption: vi.fn(async () => ({ caption: "Test photo", tags: ["test"] })),
}));

describe("ingestWorker failure & retry handling", () => {
  it("marks photo status='failed' with error reason when embedder fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 503,
        text: async () => "Embedder unavailable",
      }))
    );

    const { processPhotoById } = await import("./ingestWorker.js");

    await expect(processPhotoById(42)).rejects.toThrow("Embedder error (503)");

    const failedUpdate = queries.find((q) => q.sql.includes("SET status = 'failed'"));
    expect(failedUpdate).toBeDefined();
    expect(failedUpdate?.params[0]).toBe(42);
    expect(String(failedUpdate?.params[1])).toContain("Embedder error (503)");

    vi.unstubAllGlobals();
  });
});
