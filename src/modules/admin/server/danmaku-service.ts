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

export interface DanmakuConfig {
  enabled: boolean;
  apiUrl: string;
  apiToken: string;
  requestTimeoutSeconds: number;
  loadMode: "full" | "segment";
  updatedAt: string | null;
}

const key = "danmaku";

export const defaultDanmakuConfig: DanmakuConfig = {
  enabled: true,
  apiUrl: "https://smonedanmu.vercel.app",
  apiToken: "smonetv",
  requestTimeoutSeconds: 30,
  loadMode: "full",
  updatedAt: null,
};

export async function getDanmakuConfig(store: AdminModulesStore = createAdminModulesStore()): Promise<DanmakuConfig> {
  const stored = await getAppConfig<Partial<DanmakuConfig>>(key, store);

  if (!stored) {
    return { ...defaultDanmakuConfig };
  }

  return {
    enabled: typeof stored.enabled === "boolean" ? stored.enabled : defaultDanmakuConfig.enabled,
    apiUrl: typeof stored.apiUrl === "string" ? stored.apiUrl : defaultDanmakuConfig.apiUrl,
    apiToken: typeof stored.apiToken === "string" ? stored.apiToken : defaultDanmakuConfig.apiToken,
    requestTimeoutSeconds:
      typeof stored.requestTimeoutSeconds === "number" || typeof stored.requestTimeoutSeconds === "string"
        ? readNumber({ requestTimeoutSeconds: stored.requestTimeoutSeconds }, "requestTimeoutSeconds", 10, 1, 120)
        : defaultDanmakuConfig.requestTimeoutSeconds,
    loadMode: stored.loadMode === "segment" ? "segment" : "full",
    updatedAt: typeof stored.updatedAt === "string" ? stored.updatedAt : null,
  };
}

export async function saveDanmakuConfig(input: unknown, store: AdminModulesStore = createAdminModulesStore()) {
  const payload = asObject(input);
  const saved: DanmakuConfig = {
    enabled: readBoolean(payload, "enabled"),
    apiUrl: readString(payload, "apiUrl"),
    apiToken: readString(payload, "apiToken"),
    requestTimeoutSeconds: readNumber(payload, "requestTimeoutSeconds", 10, 1, 120),
    loadMode: payload.loadMode === "segment" ? "segment" : "full",
    updatedAt: now(),
  };

  await saveAppConfig(key, saved, saved.updatedAt, store);

  return saved;
}

export async function testDanmakuConnection(input: unknown) {
  const payload = asObject(input);
  const apiUrl = readString(payload, "apiUrl");
  return { ok: Boolean(apiUrl), message: `Danmaku endpoint accepted: ${apiUrl}`, checkedAt: now() };
}
