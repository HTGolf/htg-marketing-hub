/**
 * Outbound fetch safety for the site audit and the backlink checker.
 *
 * Rules (both callers):
 * - https only, default port only, no user:password in the URL
 * - never an IP literal, never localhost/.local/.internal/single-label hosts, never a host that resolves to a
 *   private, loopback, link-local or otherwise non-public address
 * - redirects are followed by hand, one hop at a time, and every hop is checked again; the audit refuses any
 *   hop that leaves the configured origin, the backlink checker refuses any hop that leaves https
 * - responses are read up to a size cap and only the content types the caller asked for are read at all
 *
 * SEO_ALLOW_LOCAL=1 (end-to-end tests only) additionally allows 127.0.0.1 / localhost / [::1], over http or
 * https on any port, so the tests can point at a mock site. Every other host still follows the rules above.
 */
import { lookup as dnsLookup } from "node:dns/promises";

export const USER_AGENT = "Mozilla/5.0 (compatible; SiteAudit/1.0)";
export const MAX_BYTES = 2 * 1024 * 1024;
export const REQUEST_TIMEOUT_MS = 8000;
export const MAX_REDIRECTS = 5;

export interface SafetyOptions {
  allowLocal?: boolean;
}

export type ShapeResult = { ok: true; url: URL } | { ok: false; reason: string };

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

/** After WHATWG parsing every IPv4 spelling (decimal, hex, octal, short) becomes dotted quad; IPv6 keeps brackets. */
export function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[");
}

/** Hostnames that are never public, whatever they resolve to. */
export function isReservedHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".")) return true; // single label: intranet names, "localhost"
  return /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/.test(h);
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

/** True for any address that is not a normal public unicast address. Unknown formats count as private. */
export function isPrivateAddress(address: string): boolean {
  const a = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (a.includes(":")) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (a === "::" || a === "::1") return true;
    if (/^f[cd]/.test(a)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(a)) return true; // fe80::/10 link-local
    if (/^ff/.test(a)) return true; // multicast
    if (/^64:ff9b:/.test(a)) return true; // NAT64 can reach private v4
    if (/^2001:0?db8:/.test(a)) return true; // documentation
    return false;
  }
  const n = ipv4ToInt(a);
  if (n === null) return true;
  return V4_BLOCKS.some(([base, bits]) => {
    const b = ipv4ToInt(base)!;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((b & mask) >>> 0);
  });
}

/** Checks a URL without touching the network. */
export function checkUrlShape(raw: string | URL, opts: SafetyOptions = {}): ShapeResult {
  let url: URL;
  try {
    url = typeof raw === "string" ? new URL(raw.trim()) : new URL(raw.href);
  } catch {
    return { ok: false, reason: "not a valid web address" };
  }
  const host = url.hostname.toLowerCase();
  const local = Boolean(opts.allowLocal) && isLoopbackHost(host);
  if (url.username || url.password) return { ok: false, reason: "addresses with a user name or password are not allowed" };
  if (local) {
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: "only web addresses are allowed" };
    return { ok: true, url };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "only https addresses are allowed" };
  if (url.port && url.port !== "443") return { ok: false, reason: "only the standard https port is allowed" };
  if (isIpLiteral(host)) return { ok: false, reason: "IP addresses are not allowed, use the site's domain name" };
  if (isReservedHostname(host)) return { ok: false, reason: "that host is not a public website" };
  return { ok: true, url };
}

export type Lookup = (host: string) => Promise<{ address: string }[]>;
const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

/** Resolves the host and refuses if any address is not public. Loopback is fine only in local test mode. */
export async function checkResolvesPublic(url: URL, opts: SafetyOptions & { lookup?: Lookup } = {}): Promise<string | null> {
  if (opts.allowLocal && isLoopbackHost(url.hostname)) return null;
  let addrs: { address: string }[];
  try {
    addrs = await (opts.lookup ?? defaultLookup)(url.hostname);
  } catch {
    return "the site's domain could not be found";
  }
  if (!addrs.length) return "the site's domain could not be found";
  if (addrs.some((a) => isPrivateAddress(a.address))) return "that host points to a private network address";
  return null;
}

export interface SafeFetchOptions extends SafetyOptions {
  method?: "GET" | "HEAD" | "POST";
  /** POST only: sent as application/x-www-form-urlencoded. Never logged or echoed back. */
  form?: Record<string, string>;
  /**
   * Cookies for this run. They are sent only to the jar's own origin and only over https (or http to loopback in
   * local test mode); Set-Cookie is taken only from responses on that origin.
   */
  cookies?: CookieJar;
  /** false: a redirect response is returned as is (status and location) and its target is never requested. */
  followRedirects?: boolean;
  /** When set, every hop (including the first) must stay on this origin. */
  sameOrigin?: string;
  /** Content types whose body is read; others are reported without a body. */
  accept?: string[];
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookup?: Lookup;
  /** Test seam; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

export interface RedirectHop {
  url: string;
  status: number;
}

export type SafeFetchResult =
  | {
      ok: true;
      status: number;
      /** Only set when followRedirects is false and the response was a redirect. */
      location?: string | null;
      url: string;
      finalUrl: string;
      redirects: RedirectHop[];
      contentType: string;
      body: string | null;
      bytes: number;
      truncated: boolean;
      timeMs: number;
    }
  | { ok: false; refused: boolean; error: string; url: string; redirects: RedirectHop[] };

async function readCapped(res: Response, maxBytes: number): Promise<{ text: string; bytes: number; truncated: boolean }> {
  if (!res.body) return { text: "", bytes: 0, truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (bytes + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - bytes));
      bytes = maxBytes;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    bytes += value.byteLength;
  }
  const all = new Uint8Array(bytes);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(all), bytes, truncated };
}

/** GET or HEAD with every safety rule applied. Never throws. */
export async function safeFetch(raw: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const redirects: RedirectHop[] = [];
  const maxRedirects = opts.maxRedirects ?? MAX_REDIRECTS;
  const started = Date.now();
  // One deadline for the whole call, redirects included, so a chain can't multiply the wait.
  const signal = AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let current = raw;
  const refuse = (error: string): SafeFetchResult => ({ ok: false, refused: true, error, url: raw, redirects });

  for (let hop = 0; ; hop++) {
    const shape = checkUrlShape(current, opts);
    if (!shape.ok) return refuse(shape.reason);
    const url = shape.url;
    url.hash = "";
    if (opts.sameOrigin && url.origin !== opts.sameOrigin) return refuse("it leads off the audited site");
    if (hop > 0 && !opts.sameOrigin) {
      const first = new URL(raw);
      if (url.protocol !== first.protocol) return refuse("it redirects to a different scheme");
    }
    const dns = await checkResolvesPublic(url, opts);
    if (dns) return refuse(dns);

    // The form (a password, for the storefront sign-in) goes only with the first request, never with a redirect.
    const method = hop === 0 ? (opts.method ?? "GET") : opts.method === "HEAD" ? "HEAD" : "GET";
    const headers: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
    };
    const cookie = opts.cookies?.header(url, opts);
    if (cookie) headers.Cookie = cookie;
    let body: string | undefined;
    if (method === "POST") {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(opts.form ?? {}).toString();
    }
    let res: Response;
    try {
      res = await doFetch(url.href, { method, redirect: "manual", cache: "no-store", headers, body, signal });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      return { ok: false, refused: false, error: timeout ? "timed out" : "could not connect", url: raw, redirects };
    }
    opts.cookies?.store(url, setCookiesOf(res), opts);

    if (res.status >= 300 && res.status < 400 && opts.followRedirects === false) {
      await res.body?.cancel().catch(() => {});
      return {
        ok: true,
        status: res.status,
        location: res.headers.get("location"),
        url: raw,
        finalUrl: url.href,
        redirects,
        contentType: "",
        body: null,
        bytes: 0,
        truncated: false,
        timeMs: Date.now() - started,
      };
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      redirects.push({ url: url.href, status: res.status });
      if (hop >= maxRedirects) return { ok: false, refused: false, error: "too many redirects", url: raw, redirects };
      try {
        current = new URL(res.headers.get("location")!, url).href;
      } catch {
        return { ok: false, refused: false, error: "bad redirect", url: raw, redirects };
      }
      continue;
    }

    const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const wanted = method !== "HEAD" && (opts.accept ?? ["text/html"]).some((t) => contentType === t);
    let text: string | null = null;
    let bytes = Number(res.headers.get("content-length") ?? 0) || 0;
    let truncated = false;
    if (wanted) {
      const read = await readCapped(res, opts.maxBytes ?? MAX_BYTES).catch(() => null);
      if (read) {
        text = read.text;
        bytes = read.bytes;
        truncated = read.truncated;
      }
    } else {
      await res.body?.cancel().catch(() => {});
    }
    return {
      ok: true,
      status: res.status,
      url: raw,
      finalUrl: url.href,
      redirects,
      contentType,
      body: text,
      bytes,
      truncated,
      timeMs: Date.now() - started,
    };
  }
}

function setCookiesOf(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === "function") return h.getSetCookie();
  const one = res.headers.get("set-cookie");
  return one ? [one] : [];
}

const MAX_COOKIES = 50;
const MAX_COOKIE_BYTES = 4096;

/**
 * A minimal cookie jar for one audit step, held in memory only. It is bound to one origin: cookies are taken from
 * and sent to that exact origin (scheme, host and port) and nowhere else, whatever a cookie's Domain attribute
 * says. Secure cookies go only over https. Paths are ignored (every cookie is sent on every request to the
 * origin), which is all a storefront sign-in needs.
 */
export class CookieJar {
  readonly origin: string;
  private readonly jar = new Map<string, { value: string; secure: boolean; expires: number | null }>();

  constructor(origin: string) {
    this.origin = new URL(origin).origin;
  }

  /** True only for the jar's origin over https, or http to loopback when local test mode is on. */
  private allowed(url: URL, opts: SafetyOptions): boolean {
    if (url.origin !== this.origin) return false;
    if (url.protocol === "https:") return true;
    return Boolean(opts.allowLocal) && url.protocol === "http:" && isLoopbackHost(url.hostname);
  }

  store(url: URL, setCookies: string[], opts: SafetyOptions = {}): void {
    if (!this.allowed(url, opts)) return;
    for (const line of setCookies) {
      if (line.length > MAX_COOKIE_BYTES) continue;
      const [pair, ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) continue;
      let expires: number | null = null;
      let secure = false;
      for (const a of attrs) {
        const [k, ...rest] = a.split("=");
        const key = k.trim().toLowerCase();
        const v = rest.join("=").trim();
        if (key === "secure") secure = true;
        else if (key === "max-age") {
          const n = Number.parseInt(v, 10);
          if (Number.isFinite(n)) expires = Date.now() + n * 1000;
        } else if (key === "expires" && expires === null) {
          const t = Date.parse(v);
          if (Number.isFinite(t)) expires = t;
        }
      }
      if (expires !== null && expires <= Date.now()) {
        this.jar.delete(name);
        continue;
      }
      if (!this.jar.has(name) && this.jar.size >= MAX_COOKIES) continue;
      this.jar.set(name, { value, secure, expires });
    }
  }

  /** The Cookie header for a request to `url`, or null when nothing may be sent there. */
  header(url: URL, opts: SafetyOptions = {}): string | null {
    if (!this.allowed(url, opts)) return null;
    const now = Date.now();
    const parts: string[] = [];
    for (const [name, c] of this.jar) {
      if (c.expires !== null && c.expires <= now) continue;
      if (c.secure && url.protocol !== "https:") continue;
      parts.push(`${name}=${c.value}`);
    }
    return parts.length ? parts.join("; ") : null;
  }

  get size(): number {
    return this.jar.size;
  }

  names(): string[] {
    return [...this.jar.keys()];
  }
}
