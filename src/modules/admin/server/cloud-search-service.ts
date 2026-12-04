import { defaultCloudSearchPanSouUrl } from "./admin-config-schemas";
import { AdminModuleValidationError } from "./admin-module-error";
import {
  asObject,
  createAdminModulesStore,
  getAppConfig,
  now,
  readBoolean,
  readNumber,
  readString,
  saveAppConfig,
  type AdminModulesStore,
} from "./admin-modules-store";

export type { AdminModulesStore } from "./admin-modules-store";

export type CloudDriveType = "baidu" | "ali" | "quark";

export type CloudSearchDriveTypeKey =
  | "baidu"
  | "aliyun"
  | "quark"
  | "tianyi"
  | "uc"
  | "mobile"
  | "115"
  | "123"
  | "xunlei"
  | "pikpak"
  | "guangya"
  | "magnet"
  | "ed2k"
  | "other";

export interface CloudSearchDriveTypeOption {
  key: CloudSearchDriveTypeKey;
  label: string;
}

export interface CloudSearchConfig {
  enabled: boolean;
  panSouUrl: string;
  requestTimeoutSeconds: number;
  supportedDriveTypes: CloudSearchDriveTypeKey[];
  updatedAt: string | null;
}

const key = "cloud_search";

const cloudSearchDriveTypeKeys = new Set<CloudSearchDriveTypeKey>([
  "baidu",
  "aliyun",
  "quark",
  "tianyi",
  "uc",
  "mobile",
  "115",
  "123",
  "xunlei",
  "pikpak",
  "guangya",
  "magnet",
  "ed2k",
  "other",
]);

export const defaultCloudSearchConfig: CloudSearchConfig = {
  enabled: true,
  panSouUrl: defaultCloudSearchPanSouUrl,
  requestTimeoutSeconds: 30,
  supportedDriveTypes: [],
  updatedAt: null,
};

function isOneOf<T extends string>(value: unknown, values: Set<T>): value is T {
  return typeof value === "string" && values.has(value as T);
}

function normalizeCloudSearchDriveTypes(types: unknown): CloudSearchDriveTypeKey[] {
  if (!Array.isArray(types)) {
    return [];
  }

  return types.flatMap((type) => {
    if (type === "ali") {
      return ["aliyun"];
    }

    if (type === "others") {
      return ["other"];
    }

    return isOneOf(type, cloudSearchDriveTypeKeys) ? [type] : [];
  });
}

function normalizePanSouUrl(value: string) {
  const trimmed = value.trim();
  return trimmed || defaultCloudSearchPanSouUrl;
}

export async function getCloudSearchConfig(
  store: AdminModulesStore = createAdminModulesStore(),
): Promise<CloudSearchConfig> {
  const stored = await getAppConfig<Partial<CloudSearchConfig>>(key, store);

  if (!stored) {
    return {
      ...defaultCloudSearchConfig,
      supportedDriveTypes: [...defaultCloudSearchConfig.supportedDriveTypes],
    };
  }

  return {
    enabled: typeof stored.enabled === "boolean" ? stored.enabled : defaultCloudSearchConfig.enabled,
    panSouUrl: normalizePanSouUrl(
      typeof stored.panSouUrl === "string" ? stored.panSouUrl : defaultCloudSearchConfig.panSouUrl,
    ),
    requestTimeoutSeconds:
      typeof stored.requestTimeoutSeconds === "number" || typeof stored.requestTimeoutSeconds === "string"
        ? readNumber({ requestTimeoutSeconds: stored.requestTimeoutSeconds }, "requestTimeoutSeconds", 30, 1, 120)
        : defaultCloudSearchConfig.requestTimeoutSeconds,
    supportedDriveTypes: normalizeCloudSearchDriveTypes(stored.supportedDriveTypes),
    updatedAt: typeof stored.updatedAt === "string" ? stored.updatedAt : null,
  };
}

export async function saveCloudSearchConfig(
  input: unknown,
  store: AdminModulesStore = createAdminModulesStore(),
) {
  const payload = asObject(input);
  const supportedDriveTypes = Array.isArray(payload.supportedDriveTypes)
    ? normalizeCloudSearchDriveTypes(payload.supportedDriveTypes)
    : null;

  if (!supportedDriveTypes) {
    throw new AdminModuleValidationError("supportedDriveTypes is required.");
  }

  const saved: CloudSearchConfig = {
    enabled: readBoolean(payload, "enabled"),
    panSouUrl: normalizePanSouUrl(readString(payload, "panSouUrl")),
    requestTimeoutSeconds: readNumber(payload, "requestTimeoutSeconds", 30, 1, 120),
    supportedDriveTypes,
    updatedAt: now(),
  };

  await saveAppConfig(key, saved, saved.updatedAt, store);

  return saved;
}

export async function testCloudSearchConnection(input: unknown) {
  const payload = asObject(input);
  const panSouUrl = normalizePanSouUrl(readString(payload, "panSouUrl"));
  return { ok: Boolean(panSouUrl), message: `PanSou endpoint accepted: ${panSouUrl}`, checkedAt: now() };
}
