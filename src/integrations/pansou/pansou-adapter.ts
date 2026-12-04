export type PanSouFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface PanSouSearchOptions {
  panSouUrl: string;
  query: string;
  cloudTypes?: string[];
  timeoutMs?: number;
  signal?: AbortSignal;
  fetcher?: PanSouFetch;
}

export interface PanSouResourceItem {
  id: string;
  driveType: string;
  url: string;
  password: string;
  note: string;
  datetime: string;
  source: string;
  images: string[];
}

export interface PanSouSearchResponse {
  total: number;
  items: PanSouResourceItem[];
  groupedByType: Record<string, PanSouResourceItem[]>;
}

interface RawPanSouEnvelope {
  code?: unknown;
  message?: unknown;
  data?: {
    total?: unknown;
    merged_by_type?: unknown;
  };
}

interface RawPanSouItem {
  url?: unknown;
  password?: unknown;
  note?: unknown;
  datetime?: unknown;
  source?: unknown;
  images?: unknown;
}

const DEFAULT_TIMEOUT_MS = 30_000;

function normalizePanSouEndpoint(panSouUrl: string): string {
  const trimmed = panSouUrl.trim().replace(/\/+$/, "");

  if (!trimmed) {
    throw new Error("PanSou URL is required.");
  }

  return trimmed.endsWith("/api/search") ? trimmed : `${trimmed}/api/search`;
}

function mapOutboundCloudTypes(cloudTypes?: string[]): string[] {
  if (!cloudTypes || cloudTypes.length === 0) {
    return [];
  }

  const mapped = new Set<string>();

  for (const rawType of cloudTypes) {
    const normalized = rawType.trim().toLowerCase();

    if (!normalized) {
      continue;
    }

    mapped.add(normalized === "other" ? "others" : normalized);
  }

  return Array.from(mapped);
}

function normalizeInboundDriveType(rawType: string): string {
  const normalized = rawType.trim().toLowerCase();

  if (normalized === "ali") {
    return "aliyun";
  }

  if (normalized === "others") {
    return "other";
  }

  return normalized || "other";
}

function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeImages(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => /^https?:\/\//i.test(entry));
}

function parsePanSouPayload(payload: unknown): PanSouSearchResponse {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("PanSou returned an invalid JSON response.");
  }

  const envelope = payload as RawPanSouEnvelope;

  if (
    envelope.code !== undefined &&
    envelope.code !== 0 &&
    envelope.code !== 200
  ) {
    const message =
      typeof envelope.message === "string" && envelope.message.trim()
        ? envelope.message.trim()
        : "PanSou search failed.";
    throw new Error(message);
  }

  const mergedByType = envelope.data?.merged_by_type;

  if (
    !mergedByType ||
    typeof mergedByType !== "object" ||
    Array.isArray(mergedByType)
  ) {
    return {
      total: 0,
      items: [],
      groupedByType: {},
    };
  }

  const items: PanSouResourceItem[] = [];
  const groupedByType: Record<string, PanSouResourceItem[]> = {};
  const seen = new Set<string>();

  for (const [rawDriveType, rawList] of Object.entries(
    mergedByType as Record<string, unknown>,
  )) {
    if (!Array.isArray(rawList)) {
      continue;
    }

    const driveType = normalizeInboundDriveType(rawDriveType);

    for (const rawEntry of rawList) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        continue;
      }

      const entry = rawEntry as RawPanSouItem;
      const url = readTrimmedString(entry.url);

      if (!url) {
        continue;
      }

      const dedupeKey = `${driveType}:${url}`;

      if (seen.has(dedupeKey)) {
        continue;
      }

      seen.add(dedupeKey);

      const item: PanSouResourceItem = {
        id: `${driveType}:${items.length}:${url}`,
        driveType,
        url,
        password: readTrimmedString(entry.password),
        note: readTrimmedString(entry.note),
        datetime: readTrimmedString(entry.datetime),
        source: readTrimmedString(entry.source),
        images: normalizeImages(entry.images),
      };

      items.push(item);
      groupedByType[driveType] ??= [];
      groupedByType[driveType].push(item);
    }
  }

  return {
    total: items.length,
    items,
    groupedByType,
  };
}

export async function searchPanSou({
  panSouUrl,
  query,
  cloudTypes,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  fetcher = fetch,
}: PanSouSearchOptions): Promise<PanSouSearchResponse> {
  const endpoint = normalizePanSouEndpoint(panSouUrl);
  const trimmedQuery = query.trim();
  const mappedCloudTypes = mapOutboundCloudTypes(cloudTypes);
  const effectiveTimeoutMs =
    Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), effectiveTimeoutMs);
  const onExternalAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    const body = {
      kw: trimmedQuery,
      res: "merge",
      ...(mappedCloudTypes.length > 0 ? { cloud_types: mappedCloudTypes } : {}),
    };

    const response = await fetcher(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`PanSou request failed with status ${response.status}.`);
    }

    const payload = (await response.json()) as unknown;
    return parsePanSouPayload(payload);
  } finally {
    clearTimeout(timeoutHandle);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}
