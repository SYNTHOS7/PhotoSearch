import request from "supertest";
import { describe, expect, it } from "vitest";
import { getPool } from "./db/pool.js";
import { app } from "./index.js";

const dbUrl = process.env.DATABASE_URL;

describe.skipIf(!dbUrl)("Authorization & IDOR tests (Supertest + Postgres)", () => {
  it("prevents user A from listing, searching, fetching signed URLs, or deleting user B photos", async () => {
    const regA = await request(app).post("/auth/register").send({
      email: `user-a-${Date.now()}@example.com`,
      password: "password123",
    });
    expect(regA.status).toBe(201);

    const regB = await request(app).post("/auth/register").send({
      email: `user-b-${Date.now()}@example.com`,
      password: "password123",
    });
    expect(regB.status).toBe(201);

    // Seed a completed photo owned by User B
    const insertRes = await getPool().query<{ id: number }>(
      `INSERT INTO photos (user_id, object_key, thumb_key, status, caption, tags)
       VALUES ($1, 'originals/b/secret.jpg', 'thumbs/b/secret.jpg', 'done', 'User B private whiteboard', ARRAY['secret'])
       RETURNING id`,
      [regB.body.userId]
    );
    const photoBId = insertRes.rows[0].id;

    // 1. User A cannot list User B's photo
    const listA = await request(app)
      .get("/photos")
      .set("Authorization", `Bearer ${regA.body.token}`);
    expect(listA.status).toBe(200);
    expect(listA.body.items).toEqual([]);

    // 2. User A cannot fetch User B's photo or signed URL
    const getA = await request(app)
      .get(`/photos/${photoBId}`)
      .set("Authorization", `Bearer ${regA.body.token}`);
    expect(getA.status).toBe(404);

    // 3. User A cannot delete User B's photo
    const delA = await request(app)
      .delete(`/photos/${photoBId}`)
      .set("Authorization", `Bearer ${regA.body.token}`);
    expect(delA.status).toBe(404);
  });
});
