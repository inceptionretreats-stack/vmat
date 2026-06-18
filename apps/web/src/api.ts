const BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:4000/api/v1";

export interface AuthResult {
  user: { id: string; name: string; email: string; role: string };
  accessToken: string;
  refreshToken: string;
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ? JSON.stringify(body.error) : `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  register: (body: unknown) =>
    request<AuthResult>("/auth/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body: unknown) =>
    request<AuthResult>("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  enrollFace: (images: { angle: string; image: string }[]) =>
    request<{ ok: boolean }>("/users/me/face/enroll", {
      method: "POST",
      body: JSON.stringify({ images }),
    }),
};

export function saveSession(result: AuthResult): void {
  localStorage.setItem("accessToken", result.accessToken);
  localStorage.setItem("refreshToken", result.refreshToken);
  localStorage.setItem("user", JSON.stringify(result.user));
}

export function getUser(): AuthResult["user"] | null {
  const raw = localStorage.getItem("user");
  return raw ? (JSON.parse(raw) as AuthResult["user"]) : null;
}

export function logout(): void {
  localStorage.clear();
}
