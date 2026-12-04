import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";
import { AdminModuleValidationError } from "./admin-module-error";
import { getAppConfig, saveAppConfig } from "./admin-modules-store";

export type HomepageModuleKey =
  | "carousel"
  | "welcome-announcement"
  | "continue-watching"
  | "coming-soon"
  | "trending-movies"
  | "trending-series"
  | "new-anime"
  | "trending-variety"
  | "trending-short-dramas";

export interface HomepageConfig {
  modules: Record<HomepageModuleKey, boolean>;
  updatedAt: string | null;
}

export type HomepageModulesStore = DbPort;

const modulesStoreKey = "homepage_modules";

const homepageKeys: HomepageModuleKey[] = [
  "welcome-announcement",
  "carousel",
  "continue-watching",
  "coming-soon",
  "trending-movies",
  "trending-series",
  "new-anime",
  "trending-variety",
  "trending-short-dramas",
];

export const defaultHomepageConfig: HomepageConfig = {
  modules: Object.fromEntries(homepageKeys.map((key) => [key, true])) as Record<HomepageModuleKey, boolean>,
  updatedAt: null,
};

export function createHomepageModulesStore(): HomepageModulesStore {
  return createDbAdapter();
}

function now() {
  return new Date().toISOString();
}

function asObject(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AdminModuleValidationError("Request body must be an object.");
  }

  return payload as Record<string, unknown>;
}

export function isHomepageModuleKey(value: unknown): value is HomepageModuleKey {
  return typeof value === "string" && homepageKeys.includes(value as HomepageModuleKey);
}

function normalizeHomepageConfig(stored: Partial<HomepageConfig> | null): HomepageConfig {
  const modules = { ...defaultHomepageConfig.modules };
  const rawModules =
    stored?.modules && typeof stored.modules === "object" && !Array.isArray(stored.modules)
      ? stored.modules
      : null;

  if (rawModules) {
    for (const key of homepageKeys) {
      if (typeof rawModules[key] === "boolean") {
        modules[key] = rawModules[key];
      }
    }
  }

  return {
    modules,
    updatedAt: typeof stored?.updatedAt === "string" ? stored.updatedAt : null,
  };
}

async function persistHomepageConfig(store: HomepageModulesStore, value: HomepageConfig) {
  await saveAppConfig(modulesStoreKey, value, value.updatedAt, store);
  return value;
}

export async function getHomepageConfig(
  store: HomepageModulesStore = createHomepageModulesStore(),
): Promise<HomepageConfig> {
  const stored = await getAppConfig<Partial<HomepageConfig>>(modulesStoreKey, store);
  return normalizeHomepageConfig(stored);
}

export async function saveHomepageConfig(
  input: unknown,
  store: HomepageModulesStore = createHomepageModulesStore(),
): Promise<HomepageConfig> {
  const payload = asObject(input);
  const modulesPayload = asObject(payload.modules);
  const modules = { ...defaultHomepageConfig.modules };

  for (const key of homepageKeys) {
    const value = modulesPayload[key];
    if (typeof value !== "boolean") {
      throw new AdminModuleValidationError(`modules.${key} is required.`);
    }
    modules[key] = value;
  }

  return persistHomepageConfig(store, { modules, updatedAt: now() });
}

export async function saveHomepageConfigSwitch(
  key: HomepageModuleKey,
  value: boolean,
  store: HomepageModulesStore = createHomepageModulesStore(),
): Promise<HomepageConfig> {
  const current = await getHomepageConfig(store);
  return persistHomepageConfig(store, {
    modules: {
      ...current.modules,
      [key]: value,
    },
    updatedAt: now(),
  });
}
