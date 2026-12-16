import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const COOKIE = "agent_os_session";
const SALT = "agent-os-single-user";
const MAX_AGE = 30 * 24 * 60 * 60; // seconds

export type AuthConfig = {
  enabled: boolean;
  secret: string;
  /** scrypt digest of the configured password; the plaintext is not kept. */
  digest: Buffer | null;
};

export function authConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const password = env.AGENT_OS_PASSWORD;
  if (!password) return { enabled: false, secret: "", digest: null };
  return {
    enabled: true,
    secret: env.AGENT_OS_SECRET || `agent-os:${password}`,
    digest: scryptSync(password, SALT, 32),
  };
}

function sign(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function token(config: AuthConfig, expires: number): string {
  const payload = `v1.${expires}`;
  return `${payload}.${sign(config.secret, payload)}`;
}

export function verifyPassword(
  config: AuthConfig,
  candidate: unknown,
): boolean {
  if (!config.digest || typeof candidate !== "string" || !candidate)
    return false;
  const digest = scryptSync(candidate, SALT, 32);
  return timingSafeEqual(digest, config.digest);
}

export function requestIsSecure(req: Request): boolean {
  const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return req.secure || forwarded?.toLowerCase() === "https";
}

export function issueCookie(
  config: AuthConfig,
  options: { secure?: boolean } = {},
): string {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  return `${COOKIE}=${token(config, expires)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE}${options.secure ? "; Secure" : ""}`;
}

export function clearCookie(options: { secure?: boolean } = {}): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${options.secure ? "; Secure" : ""}`;
}

function cookieValue(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return rest.join("=");
  }
  return null;
}

export function authenticated(config: AuthConfig, req: Request): boolean {
  if (!config.enabled) return true;
  const value = cookieValue(req);
  if (!value) return false;
  const [version, expires, signature] = value.split("../index");
  if (version !== "v1" || !expires || !signature) return false;
  if (Number(expires) < Date.now() / 1000) return false;
  const expected = sign(config.secret, `v1.${expires}`);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Single-user gate. Public: health, session status, login, logout. Everything
 * else under /api requires a signed cookie when AGENT_OS_PASSWORD is set.
 */
export function authMiddleware(config: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!config.enabled) return next();
    const publicPath =
      req.path === "/health" ||
      req.path === "/session" ||
      req.path === "/login" ||
      req.path === "/logout";
    if (publicPath) return next();
    if (!authenticated(config, req)) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    next();
  };
}
