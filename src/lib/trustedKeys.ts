export interface TrustedKeyEntry {
  label: string;
  publicKey: string;
}

const STORAGE_KEY = "noauth-trusted-keys-v1";
const BASE64URL_43_RE = /^[A-Za-z0-9_-]{43}$/;

export function normalizeKeyTagClient(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const stripped = trimmed
    .replace(/^https?:\/\/(?:www\.)?noauth\.uriv\.me(?:\/(?:k|pq1)\/|#)/i, "")
    .replace(/^noauth:(?:pq1:|ed25519:)?/i, "")
    .trim();
  return BASE64URL_43_RE.test(stripped) ? stripped : null;
}

export function formatShortKeyTag(publicKey: string): string {
  return `noauth:pq1:${publicKey.slice(0, 8)}…${publicKey.slice(-4)}`;
}

export function loadTrustedKeys(): TrustedKeyEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TrustedKeyEntry =>
        Boolean(item) &&
        typeof item.label === "string" &&
        typeof item.publicKey === "string" &&
        BASE64URL_43_RE.test(item.publicKey),
    );
  } catch {
    return [];
  }
}

export function saveTrustedKey(
  label: string,
  rawKey: string,
): TrustedKeyEntry[] {
  const publicKey = normalizeKeyTagClient(rawKey);
  const cleanLabel = label.trim().slice(0, 40);
  if (!publicKey || !cleanLabel) return loadTrustedKeys();

  const existing = loadTrustedKeys().filter((k) => k.publicKey !== publicKey);
  const next = [{ label: cleanLabel, publicKey }, ...existing].slice(0, 50);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function removeTrustedKey(publicKey: string): TrustedKeyEntry[] {
  const next = loadTrustedKeys().filter((k) => k.publicKey !== publicKey);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function findTrustedKeyLabel(
  publicKey: string | null | undefined,
): string | null {
  if (!publicKey) return null;
  const match = loadTrustedKeys().find((k) => k.publicKey === publicKey);
  return match?.label ?? null;
}
