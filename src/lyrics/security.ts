/**
 * Security validator for dynamic lyrics URLs returned inside API payloads
 * (e.g., TTML catalog `lyricsUrl` fields).
 *
 * Strictly permits ONLY HTTPS URLs whose hostname is equal to or a subdomain of:
 * - lrc.red
 * - binimum.org
 * - boidu.dev
 */

const ALLOWED_ROOT_DOMAINS = ['lrc.red', 'binimum.org', 'boidu.dev'] as const;

export function isAllowedDynamicLyricsUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  // Must strictly use HTTPS
  if (parsed.protocol !== 'https:') {
    return false;
  }

  // Disallow embedded credentials (user:pass@host)
  if (parsed.username || parsed.password) {
    return false;
  }

  // Disallow non-standard ports
  if (parsed.port && parsed.port !== '443') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!hostname) {
    return false;
  }

  // Disallow IP addresses or malformed labels
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':')) {
    return false;
  }

  return ALLOWED_ROOT_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );
}

/**
 * Safe fetch wrapper that validates dynamic URLs against the strict allowlist
 * before performing a network call, and also validates the final response URL
 * if redirects occurred.
 */
export async function fetchAllowedDynamicText(
  rawUrl: string,
  headers: Record<string, string> = {},
  timeoutMs = 8000,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (!isAllowedDynamicLyricsUrl(rawUrl)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(rawUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      return null;
    }
    // Re-check final redirected URL if exposed by runtime
    if (res.url && !isAllowedDynamicLyricsUrl(res.url)) {
      return null;
    }
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
