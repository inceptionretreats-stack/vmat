import { Router, type Request, type Response } from "express";
import { UserRole } from "@att/shared-types";
import { User, Organization } from "@att/db";
import { signAccessToken, signRefreshToken, encrypt, decrypt } from "@att/auth-lib";

export const googleRouter = Router();

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const STATE_TTL_MS = 10 * 60 * 1000;

function config() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackUrl:
      process.env.GOOGLE_CALLBACK_URL ??
      "http://localhost:4000/api/v1/auth/google/callback",
    webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
  };
}

function notConfiguredPage(res: Response, webOrigin: string) {
  res
    .status(503)
    .type("html")
    .send(
      `<!doctype html><meta charset="utf-8"><title>Google login unavailable</title>
       <div style="font-family:system-ui;max-width:520px;margin:80px auto;text-align:center">
         <h2>Google login isn't configured yet</h2>
         <p>Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in
         <code>.env</code> (see comments there), then restart the auth service.</p>
         <p>Meanwhile you can register or log in with email + password.</p>
         <p><a href="${webOrigin}/login">← Back to sign in</a></p>
       </div>`
    );
}

/** GET /api/v1/auth/google — kick off the OAuth consent flow. */
googleRouter.get("/google", (_req: Request, res: Response) => {
  const { clientId, callbackUrl, webOrigin } = config();
  if (!clientId) return notConfiguredPage(res, webOrigin);

  // Stateless CSRF token: AES-GCM-encrypted timestamp, verified on callback.
  const state = encrypt(String(Date.now()));
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callbackUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  res.redirect(url.toString());
});

interface GoogleProfile {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
}

/** GET /api/v1/auth/google/callback — exchange code, find/create user, issue tokens. */
googleRouter.get("/google/callback", async (req: Request, res: Response) => {
  const { clientId, clientSecret, callbackUrl, webOrigin } = config();
  if (!clientId || !clientSecret) return notConfiguredPage(res, webOrigin);

  const code = req.query.code as string | undefined;
  const state = req.query.state as string | undefined;
  if (!code || !state) return res.redirect(`${webOrigin}/login?error=oauth_missing_code`);

  // Verify the state token (freshness + integrity).
  try {
    const ts = Number(decrypt(state));
    if (!Number.isFinite(ts) || Date.now() - ts > STATE_TTL_MS) throw new Error("stale");
  } catch {
    return res.redirect(`${webOrigin}/login?error=oauth_bad_state`);
  }

  try {
    // 1) Exchange authorization code for an access token.
    const tokenRes = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange ${tokenRes.status}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    // 2) Fetch the user's profile.
    const profRes = await fetch(USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!profRes.ok) throw new Error(`userinfo ${profRes.status}`);
    const profile = (await profRes.json()) as GoogleProfile;
    const email = profile.email?.toLowerCase();
    if (!email) throw new Error("no email in profile");

    // 3) Find or create the user.
    let user = await User.findOne({ googleId: profile.sub });
    if (!user) user = await User.findOne({ email });
    if (!user) {
      // New user → bootstrap an org from their email domain (first user = admin).
      const domain = email.split("@")[1] ?? "google";
      const org = await Organization.create({ name: domain, domain });
      user = await User.create({
        organizationId: org.id,
        name: profile.name ?? email,
        email,
        role: UserRole.ORG_ADMIN,
        googleId: profile.sub,
      });
    } else if (!user.googleId) {
      user.googleId = profile.sub; // link Google to an existing email account
      await user.save();
    }

    user.lastLoginAt = new Date();
    await user.save();

    // 4) Issue our own JWTs and hand them to the SPA via the callback route.
    const accessToken = signAccessToken({
      sub: user.id,
      org: String(user.organizationId),
      role: user.role as UserRole,
    });
    const refreshToken = signRefreshToken(user.id);
    const params = new URLSearchParams({ accessToken, refreshToken });
    res.redirect(`${webOrigin}/oauth#${params.toString()}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[auth] google oauth failed", err);
    res.redirect(`${webOrigin}/login?error=oauth_failed`);
  }
});
