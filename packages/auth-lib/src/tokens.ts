import jwt from "jsonwebtoken";
import type { UserRole } from "@att/shared-types";

export interface AccessClaims {
  sub: string; // userId
  org: string; // organizationId
  role: UserRole;
}

function accessSecret(): string {
  const s = process.env.JWT_ACCESS_SECRET;
  if (!s) throw new Error("JWT_ACCESS_SECRET not set");
  return s;
}

function refreshSecret(): string {
  const s = process.env.JWT_REFRESH_SECRET;
  if (!s) throw new Error("JWT_REFRESH_SECRET not set");
  return s;
}

export function signAccessToken(claims: AccessClaims): string {
  const ttl = Number(process.env.JWT_ACCESS_TTL ?? 900);
  return jwt.sign(claims, accessSecret(), { expiresIn: ttl });
}

export function signRefreshToken(userId: string): string {
  const ttl = Number(process.env.JWT_REFRESH_TTL ?? 2592000);
  return jwt.sign({ sub: userId, typ: "refresh" }, refreshSecret(), { expiresIn: ttl });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, accessSecret()) as AccessClaims;
}

export function verifyRefreshToken(token: string): { sub: string } {
  return jwt.verify(token, refreshSecret()) as { sub: string };
}
