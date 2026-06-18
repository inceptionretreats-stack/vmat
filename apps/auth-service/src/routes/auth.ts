import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import {
  RegisterSchema,
  LoginSchema,
  RefreshSchema,
  PasswordResetRequestSchema,
  PasswordResetConfirmSchema,
  MfaVerifySchema,
  UserRole,
} from "@att/shared-types";
import { User, Organization, AuditLog } from "@att/db";
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  verifyAccessToken,
  encrypt,
  decrypt,
  sha256,
} from "@att/auth-lib";

export const authRouter = Router();

const BCRYPT_ROUNDS = 12;

function issueTokens(user: { id: string; organizationId: unknown; role: string }) {
  return {
    accessToken: signAccessToken({
      sub: user.id,
      org: String(user.organizationId),
      role: user.role as UserRole,
    }),
    refreshToken: signRefreshToken(user.id),
  };
}

async function audit(orgId: unknown, actorId: string | null, action: string, req: Request) {
  await AuditLog.create({
    organizationId: orgId,
    actorId,
    action,
    ip: req.ip,
    timestamp: new Date(),
  });
}

/** POST /register — creates org (if name given) + first user as org_admin, else employee in existing org. */
authRouter.post("/register", async (req: Request, res: Response) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const dto = parsed.data;

  let organizationId = dto.organizationId;
  let role: UserRole = UserRole.EMPLOYEE;

  if (dto.organizationName) {
    const org = await Organization.create({ name: dto.organizationName });
    organizationId = org.id;
    role = UserRole.ORG_ADMIN; // first user of a new org administers it
  }
  if (!organizationId) {
    return res.status(400).json({ error: "organizationId or organizationName required" });
  }

  const existing = await User.findOne({ organizationId, email: dto.email.toLowerCase() });
  if (existing) return res.status(409).json({ error: "email already registered" });

  const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
  const user = await User.create({
    organizationId,
    name: dto.name,
    email: dto.email.toLowerCase(),
    passwordHash,
    department: dto.department,
    designation: dto.designation,
    role,
  });

  await audit(organizationId, user.id, "user.register", req);
  return res.status(201).json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    ...issueTokens({ id: user.id, organizationId, role }),
  });
});

/** POST /login — verifies password + MFA (if enabled). */
authRouter.post("/login", async (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { email, password, mfaCode } = parsed.data;

  const user = await User.findOne({ email: email.toLowerCase() }).select(
    "+passwordHash +mfa.secret"
  );
  if (!user?.passwordHash) return res.status(401).json({ error: "invalid credentials" });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "invalid credentials" });

  if (user.mfa?.enabled) {
    if (!mfaCode) return res.status(401).json({ error: "mfa_required" });
    const secret = user.mfa.secret ? decrypt(user.mfa.secret) : "";
    if (!authenticator.verify({ token: mfaCode, secret })) {
      return res.status(401).json({ error: "invalid mfa code" });
    }
  }

  user.lastLoginAt = new Date();
  await user.save();
  await audit(user.organizationId, user.id, "user.login", req);

  return res.json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    ...issueTokens({ id: user.id, organizationId: user.organizationId, role: user.role }),
  });
});

/** POST /refresh — exchange a refresh token for a new access token. */
authRouter.post("/refresh", async (req: Request, res: Response) => {
  const parsed = RefreshSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  try {
    const { sub } = verifyRefreshToken(parsed.data.refreshToken);
    const user = await User.findById(sub);
    if (!user) return res.status(401).json({ error: "user not found" });
    return res.json(
      issueTokens({ id: user.id, organizationId: user.organizationId, role: user.role })
    );
  } catch {
    return res.status(401).json({ error: "invalid refresh token" });
  }
});

/** POST /password/reset/request — issues a one-time token (returned in dev; emailed in prod). */
authRouter.post("/password/reset/request", async (req: Request, res: Response) => {
  const parsed = PasswordResetRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const user = await User.findOne({ email: parsed.data.email.toLowerCase() });
  // Always 200 to avoid email enumeration.
  if (!user) return res.json({ ok: true });

  const token = crypto.randomBytes(32).toString("hex");
  user.set("passwordReset.tokenHash", sha256(token));
  user.set("passwordReset.expiresAt", new Date(Date.now() + 60 * 60 * 1000));
  await user.save();

  const payload: Record<string, unknown> = { ok: true };
  if (process.env.NODE_ENV !== "production") payload.devToken = token; // emailed in prod
  return res.json(payload);
});

/** POST /password/reset/confirm — sets a new password using the token. */
authRouter.post("/password/reset/confirm", async (req: Request, res: Response) => {
  const parsed = PasswordResetConfirmSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const user = await User.findOne({
    "passwordReset.tokenHash": sha256(parsed.data.token),
  }).select("+passwordReset.expiresAt +passwordReset.tokenHash");
  const expiresAt = user?.get("passwordReset.expiresAt") as Date | undefined;
  if (!user || !expiresAt || expiresAt.getTime() < Date.now()) {
    return res.status(400).json({ error: "invalid or expired token" });
  }

  user.passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_ROUNDS);
  user.set("passwordReset.tokenHash", undefined);
  user.set("passwordReset.expiresAt", undefined);
  await user.save();
  await audit(user.organizationId, user.id, "user.password_reset", req);
  return res.json({ ok: true });
});

/** Extract authenticated userId from the access token header. */
function authedUserId(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  try {
    return verifyAccessToken(header.slice(7)).sub;
  } catch {
    return null;
  }
}

/** POST /mfa/setup — generates a TOTP secret + QR (not yet enabled). */
authRouter.post("/mfa/setup", async (req: Request, res: Response) => {
  const userId = authedUserId(req);
  if (!userId) return res.status(401).json({ error: "unauthenticated" });
  const user = await User.findById(userId);
  if (!user) return res.status(404).json({ error: "user not found" });

  const secret = authenticator.generateSecret();
  user.set("mfa.secret", encrypt(secret));
  user.set("mfa.enabled", false); // enabled only after first verify
  await user.save();

  const otpauth = authenticator.keyuri(user.email, "AttendanceTracker", secret);
  const qrDataUrl = await QRCode.toDataURL(otpauth);
  return res.json({ otpauth, qrDataUrl });
});

/** POST /mfa/verify — confirms the code and enables MFA. */
authRouter.post("/mfa/verify", async (req: Request, res: Response) => {
  const userId = authedUserId(req);
  if (!userId) return res.status(401).json({ error: "unauthenticated" });
  const parsed = MfaVerifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const user = await User.findById(userId).select("+mfa.secret");
  if (!user?.mfa?.secret) return res.status(400).json({ error: "mfa not initialized" });

  const secret = decrypt(user.mfa.secret);
  if (!authenticator.verify({ token: parsed.data.code, secret })) {
    return res.status(401).json({ error: "invalid code" });
  }
  user.set("mfa.enabled", true);
  await user.save();
  await audit(user.organizationId, user.id, "user.mfa_enabled", req);
  return res.json({ ok: true, mfaEnabled: true });
});
