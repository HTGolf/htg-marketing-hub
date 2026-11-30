export const MIN_PASSWORD_LENGTH = 10;

/**
 * Only allow same-origin relative paths ("/foo"), never "//host", "/\host",
 * absolute URLs or anything with control characters. Falls back to "/".
 */
export function safeNext(next: string | null | undefined): string {
  if (!next) return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return "/";
  return next;
}

/** Returns an error message, or null when the password pair is acceptable. */
export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) return "Passwords do not match.";
  return null;
}

export type HashSession =
  | { kind: "session"; accessToken: string; refreshToken: string; type: string | null }
  | { kind: "error"; message: string }
  | { kind: "none" };

/**
 * Parses the URL fragment Supabase's implicit flow appends to the redirect
 * ("#access_token=...&refresh_token=...&type=invite" or "#error=...").
 * Pure: never logs or stores anything.
 */
export function parseAuthHash(hash: string | null | undefined): HashSession {
  if (!hash) return { kind: "none" };
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) {
    return { kind: "session", accessToken, refreshToken, type: params.get("type") };
  }
  if (params.has("error") || params.has("error_code")) {
    return { kind: "error", message: params.get("error_description") ?? params.get("error") ?? "error" };
  }
  return { kind: "none" };
}

/** Where to send the user after the session from a link is established. */
export function destinationForLinkType(type: string | null | undefined): string {
  return type === "invite" || type === "recovery" ? "/set-password" : "/";
}
