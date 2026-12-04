import { searchPanSou, type PanSouFetch } from "@/integrations/pansou";
import {
  getCloudSearchConfig,
  type CloudSearchDriveTypeKey,
} from "@/modules/admin";
import { createTrackedThirdPartyFetch } from "@/modules/stats";

export type CloudSearchStore = NonNullable<Parameters<typeof getCloudSearchConfig>[0]>;

export interface CloudSearchInput {
  query: string;
  driveTypes?: CloudSearchDriveTypeKey[];
}

export interface CloudSearchStartEvent {
  total: number;
  driveTypes: Array<{
    key: CloudSearchDriveTypeKey;
    label: string;
  }>;
}

export interface CloudSearchBatchEvent {
  driveType: CloudSearchDriveTypeKey | null;
  driveLabel: string | null;
  items: CloudSearchItem[];
  completed: number;
  total: number;
  error?: string;
}

export interface CloudSearchOptions {
  cloudSearchStore?: CloudSearchStore;
  fetcher?: PanSouFetch;
  searcher?: typeof searchPanSou;
  signal?: AbortSignal;
  onStart?: (event: CloudSearchStartEvent) => void;
  onResult?: (event: CloudSearchBatchEvent) => void;
}

export interface CloudSearchItem {
  id: string;
  driveType: CloudSearchDriveTypeKey;
  driveLabel: string;
  title: string;
  url: string;
  password: string;
  datetime: string;
  source: string;
  images: string[];
}

export interface CloudSearchDriveGroup {
  key: CloudSearchDriveTypeKey;
  label: string;
  count: number;
}

export interface CloudSearchResponse {
  query: string;
  total: number;
  items: CloudSearchItem[];
  driveTypes: CloudSearchDriveGroup[];
}

export class CloudSearchValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudSearchValidationError";
  }
}

export class CloudSearchDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudSearchDisabledError";
  }
}

export class CloudSearchUpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudSearchUpstreamError";
  }
}

export const cloudSearchDriveTypeLabels: Record<CloudSearchDriveTypeKey, string> = {
  baidu: "百度网盘",
  aliyun: "阿里云盘",
  quark: "夸克网盘",
  tianyi: "天翼云盘",
  uc: "UC网盘",
  mobile: "移动云盘",
  "115": "115网盘",
  "123": "123云盘",
  xunlei: "迅雷网盘",
  pikpak: "PikPak",
  guangya: "光鸭网盘",
  magnet: "磁力链接",
  ed2k: "电驴链接",
  other: "其他",
};

const validDriveTypeKeys = new Set<CloudSearchDriveTypeKey>(
  Object.keys(cloudSearchDriveTypeLabels) as CloudSearchDriveTypeKey[],
);

function normalizeDriveTypeKey(rawKey: string): CloudSearchDriveTypeKey {
  return validDriveTypeKeys.has(rawKey as CloudSearchDriveTypeKey)
    ? (rawKey as CloudSearchDriveTypeKey)
    : "other";
}

function resolveEffectiveDriveTypes(
  requestedDriveTypes: CloudSearchDriveTypeKey[] | undefined,
  configuredDriveTypes: CloudSearchDriveTypeKey[],
): {
  cloudTypesParam: CloudSearchDriveTypeKey[] | undefined;
  allowedSet: Set<CloudSearchDriveTypeKey> | null;
  emptyIntersection: boolean;
} {
  const configuredSet =
    configuredDriveTypes.length > 0 ? new Set(configuredDriveTypes) : null;
  const requestedSet =
    requestedDriveTypes && requestedDriveTypes.length > 0
      ? new Set(requestedDriveTypes)
      : null;

  if (requestedSet && configuredSet) {
    const intersected = Array.from(requestedSet).filter((type) =>
      configuredSet.has(type),
    );

    return {
      cloudTypesParam: intersected,
      allowedSet: new Set(intersected),
      emptyIntersection: intersected.length === 0,
    };
  }

  if (requestedSet) {
    const requestedList = Array.from(requestedSet);
    return {
      cloudTypesParam: requestedList,
      allowedSet: requestedSet,
      emptyIntersection: false,
    };
  }

  if (configuredSet) {
    return {
      cloudTypesParam: Array.from(configuredSet),
      allowedSet: configuredSet,
      emptyIntersection: false,
    };
  }

  return {
    cloudTypesParam: undefined,
    allowedSet: null,
    emptyIntersection: false,
  };
}

function readUpstreamErrorMessage(error: unknown) {
  return error instanceof Error && error.message.trim()
    ? error.message.trim()
    : "网盘搜索服务请求失败，请稍后重试。";
}

function collectCloudSearchItems(
  rawItems: Awaited<ReturnType<typeof searchPanSou>>["items"],
  {
    allowedSet,
    seenKeys,
    countsByType,
    targetItems,
  }: {
    allowedSet: Set<CloudSearchDriveTypeKey> | null;
    seenKeys: Set<string>;
    countsByType: Map<CloudSearchDriveTypeKey, number>;
    targetItems: CloudSearchItem[];
  },
): CloudSearchItem[] {
  const batchItems: CloudSearchItem[] = [];

  for (const rawItem of rawItems) {
    const driveType = normalizeDriveTypeKey(rawItem.driveType);

    if (allowedSet && !allowedSet.has(driveType)) {
      continue;
    }

    const dedupeKey = `${driveType}:${rawItem.url}`;

    if (seenKeys.has(dedupeKey)) {
      continue;
    }

    seenKeys.add(dedupeKey);

    const driveLabel = cloudSearchDriveTypeLabels[driveType];
    const normalizedItem: CloudSearchItem = {
      id: rawItem.id,
      driveType,
      driveLabel,
      title: rawItem.note || rawItem.url,
      url: rawItem.url,
      password: rawItem.password,
      datetime: rawItem.datetime,
      source: rawItem.source,
      images: rawItem.images,
    };

    batchItems.push(normalizedItem);
    targetItems.push(normalizedItem);
    countsByType.set(driveType, (countsByType.get(driveType) ?? 0) + 1);
  }

  return batchItems;
}

export async function searchCloudResources(
  input: CloudSearchInput,
  {
    cloudSearchStore,
    fetcher,
    searcher = searchPanSou,
    signal,
    onStart,
    onResult,
  }: CloudSearchOptions = {},
): Promise<CloudSearchResponse> {
  const query = input.query.trim();

  if (!query) {
    throw new CloudSearchValidationError("q is required.");
  }

  const config = await getCloudSearchConfig(cloudSearchStore);

  if (!config.enabled) {
    throw new CloudSearchDisabledError("网盘搜索功能未启用。");
  }

  const { cloudTypesParam, allowedSet, emptyIntersection } =
    resolveEffectiveDriveTypes(input.driveTypes, config.supportedDriveTypes);

  if (emptyIntersection) {
    onStart?.({ total: 0, driveTypes: [] });
    return {
      query,
      total: 0,
      items: [],
      driveTypes: [],
    };
  }

  const resolvedFetcher = fetcher ?? createTrackedThirdPartyFetch();
  const timeoutMs = config.requestTimeoutSeconds * 1000;
  const items: CloudSearchItem[] = [];
  const seenKeys = new Set<string>();
  const countsByType = new Map<CloudSearchDriveTypeKey, number>();

  if (cloudTypesParam && cloudTypesParam.length > 1) {
    const total = cloudTypesParam.length;
    onStart?.({
      total,
      driveTypes: cloudTypesParam.map((key) => ({
        key,
        label: cloudSearchDriveTypeLabels[key],
      })),
    });

    let completed = 0;
    let successCount = 0;
    let lastErrorMessage = "";

    await Promise.all(
      cloudTypesParam.map(async (driveType) => {
        const driveLabel = cloudSearchDriveTypeLabels[driveType];

        try {
          const upstreamResponse = await searcher({
            panSouUrl: config.panSouUrl,
            query,
            cloudTypes: [driveType],
            timeoutMs,
            signal,
            fetcher: resolvedFetcher,
          });

          successCount += 1;
          completed += 1;
          const batchItems = collectCloudSearchItems(upstreamResponse.items, {
            allowedSet,
            seenKeys,
            countsByType,
            targetItems: items,
          });

          onResult?.({
            driveType,
            driveLabel,
            items: batchItems,
            completed,
            total,
          });
        } catch (error) {
          completed += 1;
          const message = readUpstreamErrorMessage(error);
          lastErrorMessage = message;

          onResult?.({
            driveType,
            driveLabel,
            items: [],
            completed,
            total,
            error: message,
          });
        }
      }),
    );

    if (successCount === 0) {
      throw new CloudSearchUpstreamError(
        lastErrorMessage || "网盘搜索服务请求失败，请稍后重试。",
      );
    }
  } else {
    const singleDriveType = cloudTypesParam?.[0] ?? null;
    const singleDriveLabel = singleDriveType
      ? cloudSearchDriveTypeLabels[singleDriveType]
      : null;

    onStart?.({
      total: 1,
      driveTypes: singleDriveType
        ? [{ key: singleDriveType, label: cloudSearchDriveTypeLabels[singleDriveType] }]
        : [],
    });

    let upstreamResponse: Awaited<ReturnType<typeof searchPanSou>>;

    try {
      upstreamResponse = await searcher({
        panSouUrl: config.panSouUrl,
        query,
        cloudTypes: cloudTypesParam,
        timeoutMs,
        signal,
        fetcher: resolvedFetcher,
      });
    } catch (error) {
      throw new CloudSearchUpstreamError(readUpstreamErrorMessage(error));
    }

    const batchItems = collectCloudSearchItems(upstreamResponse.items, {
      allowedSet,
      seenKeys,
      countsByType,
      targetItems: items,
    });

    onResult?.({
      driveType: singleDriveType,
      driveLabel: singleDriveLabel,
      items: batchItems,
      completed: 1,
      total: 1,
    });
  }

  const driveTypes: CloudSearchDriveGroup[] = Array.from(
    countsByType.entries(),
  )
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      key,
      label: cloudSearchDriveTypeLabels[key],
      count,
    }));

  return {
    query,
    total: items.length,
    items,
    driveTypes,
  };
}
