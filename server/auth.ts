import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import { audit } from "./audit.js";

const known = config.tokens.map(({ label, value }) => ({
  label,
  hash: crypto.createHash("sha256").update(value).digest(),
}));

// Only return a server-configured label; never trust a label from the client.
export function checkToken(candidate: unknown): string | null {
  if (typeof candidate !== "string" || candidate.length === 0) return null;
  const hash = crypto.createHash("sha256").update(candidate).digest();
  let label: string | null = null;
  for (const entry of known) {
    if (crypto.timingSafeEqual(hash, entry.hash)) label = entry.label;
  }
  return label;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const label = checkToken(token);
  if (label) {
    res.locals.actor = label;
    return next();
  }
  audit("auth.fail", { path: req.path, ip: req.ip, actor: "unknown" });
  res.status(401).json({ error: "unauthorized" });
}
