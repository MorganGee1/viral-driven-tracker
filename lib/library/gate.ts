import crypto from "node:crypto";

/**
 * The library's lock. Server only, and nothing here touches the database or the request: it is given the
 * values and answers yes or no, so it can be tested on its own.
 *
 * Two things live here:
 *   1. The password. Kept as a salted scrypt hash, so reading the database does not give the password away.
 *   2. The pass. Once a browser has typed the right password it is handed a cookie that says "let in until
 *      <date>", signed with the library's signing key. The key is replaced whenever the password changes,
 *      so every pass handed out before stops working at that moment.
 */

export const PASS_COOKIE = "vd_library";
export const PASS_DAYS = 30;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;

const N = 16384, R = 8, P = 1, KEYLEN = 32;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function checkPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored || !password || password.length > MAX_PASSWORD) return false;
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const cost = { N: Number(n), r: Number(r), p: Number(p) };
  // only ever the settings this file writes: a damaged row must not be able to ask for a huge amount of work
  if (cost.N !== N || cost.r !== R || cost.p !== P) return false;
  try {
    const want = Buffer.from(hash, "base64");
    const got = crypto.scryptSync(password.normalize("NFKC"), Buffer.from(salt, "base64"), want.length, cost);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  } catch {
    return false;
  }
}

/** A fresh signing key. Stored in the library's settings row. */
export const newSessionKey = () => crypto.randomBytes(32).toString("hex");

const sign = (key: string, text: string) => crypto.createHmac("sha256", key).update(text).digest("hex");

/** The cookie value for a browser that typed the right password. */
export function makePass(key: string, now = Date.now()): string {
  const until = Math.floor(now / 1000) + PASS_DAYS * 86400;
  return `${until}.${sign(key, `library-pass-v1:${until}`)}`;
}

/** True when the cookie was signed with the key in use and has not run out. */
export function passGood(value: string | undefined | null, key: string | null | undefined, now = Date.now()): boolean {
  if (!value || !key) return false;
  const m = value.match(/^(\d{9,12})\.([a-f0-9]{64})$/);
  if (!m) return false;
  if (Number(m[1]) * 1000 <= now) return false;
  const want = Buffer.from(sign(key, `library-pass-v1:${m[1]}`), "hex");
  const got = Buffer.from(m[2], "hex");
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** The visitor's address, scrambled, for counting wrong tries without keeping the address itself. */
export const scrambleIp = (key: string, ip: string) => sign(key, `library-ip-v1:${ip}`).slice(0, 32);
