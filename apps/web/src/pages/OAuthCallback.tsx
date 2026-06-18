import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/**
 * Landing page for the Google OAuth redirect. The auth-service appends the
 * issued tokens to the URL fragment (#accessToken=..&refreshToken=..); we store
 * them and forward to the dashboard. Using the hash keeps tokens out of server
 * logs and the Referer header.
 */
export function OAuthCallback() {
  const nav = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = params.get("accessToken");
    const refreshToken = params.get("refreshToken");
    if (accessToken && refreshToken) {
      localStorage.setItem("accessToken", accessToken);
      localStorage.setItem("refreshToken", refreshToken);
      // Minimal user record; the dashboard reads richer data from the API later.
      localStorage.setItem("user", JSON.stringify({ name: "Google user", role: "org_admin" }));
      nav("/dashboard", { replace: true });
    } else {
      nav("/login?error=oauth_no_tokens", { replace: true });
    }
  }, [nav]);

  return <div className="centered"><p className="muted">Signing you in…</p></div>;
}
