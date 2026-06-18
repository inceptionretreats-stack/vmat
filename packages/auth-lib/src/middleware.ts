import type { Request, Response, NextFunction } from "express";
import { ROLE_RANK, type UserRole } from "@att/shared-types";
import { verifyAccessToken, type AccessClaims } from "./tokens.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AccessClaims;
    }
  }
}

/** Require a valid access token; attaches `req.auth`. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "missing bearer token" });
    return;
  }
  try {
    req.auth = verifyAccessToken(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: "invalid or expired token" });
  }
}

/** Require the caller's role to rank >= the given minimum role. */
export function requireRole(minRole: UserRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    if (ROLE_RANK[req.auth.role] < ROLE_RANK[minRole]) {
      res.status(403).json({ error: "insufficient role" });
      return;
    }
    next();
  };
}

/**
 * Enforce tenant isolation: the route's :orgId (or body.organizationId) must
 * match the caller's org, unless the caller is a super_admin.
 */
export function requireSameOrg(getOrgId: (req: Request) => string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    if (req.auth.role === "super_admin") return next();
    const target = getOrgId(req);
    if (target && target !== req.auth.org) {
      res.status(403).json({ error: "cross-tenant access denied" });
      return;
    }
    next();
  };
}
