const concreteResolutionPattern = /^(?:4K|2K|1080P|720P|480P|标清)$/i;
const m3u8StreamResolutionPattern =
  /#EXT-X-STREAM-INF:[^\r\n]*RESOLUTION=(\d+)x(\d+)/gi;

/**
 * Classifies a video frame width and height into a standard quality tier.
 */
export function classifyVideoResolution(
  width: number,
  height: number,
): string | undefined {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }

  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);

  if (longEdge >= 3840 || shortEdge >= 2160) {
    return "4K";
  }

  if (longEdge >= 2560 || shortEdge >= 1440) {
    return "2K";
  }

  if (longEdge >= 1920 || shortEdge >= 1080) {
    return "1080P";
  }

  if (longEdge >= 1280 || shortEdge >= 720) {
    return "720P";
  }

  return "标清";
}

/**
 * Returns true if the quality label already represents a concrete resolution tier.
 */
export function isConcreteResolutionQuality(quality?: string): boolean {
  if (!quality) {
    return false;
  }

  return concreteResolutionPattern.test(quality.trim());
}

/**
 * Parses an HLS master playlist and maps its highest stream resolution to a quality tier.
 */
export function parseM3u8Quality(manifestText: string): string | undefined {
  if (!manifestText) {
    return undefined;
  }

  let bestWidth = 0;
  let bestHeight = 0;
  let bestLongEdge = 0;
  let bestPixels = 0;

  m3u8StreamResolutionPattern.lastIndex = 0;
  let match: RegExpExecArray | null =
    m3u8StreamResolutionPattern.exec(manifestText);

  while (match !== null) {
    const width = Number(match[1]);
    const height = Number(match[2]);

    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0
    ) {
      const longEdge = Math.max(width, height);
      const pixels = width * height;

      if (
        longEdge > bestLongEdge ||
        (longEdge === bestLongEdge && pixels > bestPixels)
      ) {
        bestWidth = width;
        bestHeight = height;
        bestLongEdge = longEdge;
        bestPixels = pixels;
      }
    }

    match = m3u8StreamResolutionPattern.exec(manifestText);
  }

  if (!bestWidth || !bestHeight) {
    return undefined;
  }

  return classifyVideoResolution(bestWidth, bestHeight);
}
