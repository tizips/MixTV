import {
  asObject,
  createAdminModulesStore,
  getAppConfig,
  now,
  readBoolean,
  readNumber,
  saveAppConfig,
  type AdminModulesStore,
} from "./admin-modules-store";

export type { AdminModulesStore } from "./admin-modules-store";

export interface TimingManagementConfig {
  autoRefreshEnabled: boolean;
  maxRecordsPerRun: number;
  recentActiveDays: number;
  onlyRefreshOngoingSeries: boolean;
  maxSearchPages: number;
  siteCacheSeconds: number;
  updatedAt: string | null;
}

const key = "timing_management";

export const defaultTimingManagementConfig: TimingManagementConfig = {
  autoRefreshEnabled: true,
  maxRecordsPerRun: 100,
  recentActiveDays: 30,
  onlyRefreshOngoingSeries: true,
  maxSearchPages: 3,
  siteCacheSeconds: 3600,
  updatedAt: null,
};

export async function getTimingManagementConfig(
  store: AdminModulesStore = createAdminModulesStore(),
): Promise<TimingManagementConfig> {
  const stored = await getAppConfig<Partial<TimingManagementConfig>>(key, store);

  if (!stored) {
    return { ...defaultTimingManagementConfig };
  }

  return {
    autoRefreshEnabled:
      typeof stored.autoRefreshEnabled === "boolean"
        ? stored.autoRefreshEnabled
        : defaultTimingManagementConfig.autoRefreshEnabled,
    maxRecordsPerRun:
      typeof stored.maxRecordsPerRun === "number" || typeof stored.maxRecordsPerRun === "string"
        ? readNumber({ maxRecordsPerRun: stored.maxRecordsPerRun }, "maxRecordsPerRun", 100, 1, 1000)
        : defaultTimingManagementConfig.maxRecordsPerRun,
    recentActiveDays:
      typeof stored.recentActiveDays === "number" || typeof stored.recentActiveDays === "string"
        ? readNumber({ recentActiveDays: stored.recentActiveDays }, "recentActiveDays", 30, 1, 365)
        : defaultTimingManagementConfig.recentActiveDays,
    onlyRefreshOngoingSeries:
      typeof stored.onlyRefreshOngoingSeries === "boolean"
        ? stored.onlyRefreshOngoingSeries
        : defaultTimingManagementConfig.onlyRefreshOngoingSeries,
    maxSearchPages:
      typeof stored.maxSearchPages === "number" || typeof stored.maxSearchPages === "string"
        ? readNumber({ maxSearchPages: stored.maxSearchPages }, "maxSearchPages", 3, 1, 20)
        : defaultTimingManagementConfig.maxSearchPages,
    siteCacheSeconds:
      typeof stored.siteCacheSeconds === "number" || typeof stored.siteCacheSeconds === "string"
        ? readNumber({ siteCacheSeconds: stored.siteCacheSeconds }, "siteCacheSeconds", 3600, 0, 86400)
        : defaultTimingManagementConfig.siteCacheSeconds,
    updatedAt: typeof stored.updatedAt === "string" ? stored.updatedAt : null,
  };
}

export async function saveTimingManagementConfig(
  input: unknown,
  store: AdminModulesStore = createAdminModulesStore(),
) {
  const payload = asObject(input);
  const saved: TimingManagementConfig = {
    autoRefreshEnabled: readBoolean(payload, "autoRefreshEnabled"),
    maxRecordsPerRun: readNumber(payload, "maxRecordsPerRun", 100, 1, 1000),
    recentActiveDays: readNumber(payload, "recentActiveDays", 30, 1, 365),
    onlyRefreshOngoingSeries: readBoolean(payload, "onlyRefreshOngoingSeries"),
    maxSearchPages: readNumber(payload, "maxSearchPages", 3, 1, 20),
    siteCacheSeconds: readNumber(payload, "siteCacheSeconds", 3600, 0, 86400),
    updatedAt: now(),
  };

  await saveAppConfig(key, saved, saved.updatedAt, store);

  return saved;
}
