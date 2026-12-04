import { parseM3u8Quality } from "@/modules/playback/domain/playback-quality";

const defaultProbeTimeoutMs = 3000;
const defaultProbeHeaders = {
  Accept: "application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};

export type ProbeM3u8Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface ProbeM3u8QualityOptions {
  fetcher?: ProbeM3u8Fetch;
  timeoutMs?: number;
}

function isHttpOrHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Fetches an HLS playlist URL within a short timeout and extracts its quality tier.
 */
export async function probeM3u8Quality(
  m3u8Url: string,
  { fetcher = fetch, timeoutMs = defaultProbeTimeoutMs }: ProbeM3u8QualityOptions = {},
): Promise<string | undefined> {
  const trimmedUrl = m3u8Url.trim();

  if (!trimmedUrl || !isHttpOrHttpsUrl(trimmedUrl)) {
    return undefined;
  }

  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : defaultProbeTimeoutMs;
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), effectiveTimeoutMs);

  try {
    const response = await fetcher(trimmedUrl, {
      headers: defaultProbeHeaders,
      signal: controller.signal,
    });

    if (!response.ok) {
      return undefined;
    }

    const text = await response.text();
    return parseM3u8Quality(text);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeoutHandle);
  }
}
