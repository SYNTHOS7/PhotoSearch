import type { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { getPool } from "./db/pool.js";

const CredentialsSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev_only_secret_change_me";
}

export interface AuthedRequest extends Request {
  userId?: number;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing Bearer token" });
    return;
  }

  try {
    const payload = jwt.verify(header.slice(7), getJwtSecret()) as { userId: number };
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

export async function registerUser(body: unknown): Promise<{ token: string; userId: number }> {
  const { email, password } = CredentialsSchema.parse(body);
  const hash = await bcrypt.hash(password, 10);
  const res = await getPool().query<{ id: number }>(
    `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id`,
    [email.toLowerCase(), hash]
  );
  const userId = res.rows[0].id;
  const token = jwt.sign({ userId }, getJwtSecret(), { expiresIn: "7d" });
  return { token, userId };
}

export async function loginUser(body: unknown): Promise<{ token: string; userId: number }> {
  const { email, password } = CredentialsSchema.parse(body);
  const res = await getPool().query<{ id: number; password_hash: string }>(
    `SELECT id, password_hash FROM users WHERE email = $1`,
    [email.toLowerCase()]
  );
  const user = res.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new Error("Invalid email or password");
  }
  const token = jwt.sign({ userId: user.id }, getJwtSecret(), { expiresIn: "7d" });
  return { token, userId: user.id };
}
