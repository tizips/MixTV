import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";
import { AdminModuleValidationError } from "./admin-module-error";

export type AdminModulesStore = DbPort;

export function createAdminModulesStore(): AdminModulesStore {
  return createDbAdapter();
}

export function now() {
  return new Date().toISOString();
}

export function asObject(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AdminModuleValidationError("Request body must be an object.");
  }

  return payload as Record<string, unknown>;
}

export function readString(payload: Record<string, unknown>, key: string): string;
export function readString(payload: Record<string, unknown>, key: string, required: false): string | undefined;
export function readString(payload: Record<string, unknown>, key: string, required = true) {
  const value = payload[key];

  if (typeof value !== "string") {
    if (!required) {
      return undefined;
    }

    throw new AdminModuleValidationError(`${key} is required.`);
  }

  return value.trim();
}

export function readBoolean(payload: Record<string, unknown>, key: string): boolean;
export function readBoolean(payload: Record<string, unknown>, key: string, required: false): boolean | undefined;
export function readBoolean(payload: Record<string, unknown>, key: string, required = true) {
  const value = payload[key];

  if (typeof value !== "boolean") {
    if (!required) {
      return undefined;
    }

    throw new AdminModuleValidationError(`${key} is required.`);
  }

  return value;
}

export function readNumber(payload: Record<string, unknown>, key: string, fallback: number, min: number, max: number) {
  const value = payload[key];
  const number = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(number)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(number)));
}

export function normalizeTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return typeof value === "string" && value ? value : null;
}

export function parseJsonObject<T>(value: unknown): T | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as T;
  }

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as T;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function getAppConfig<T>(
  key: string,
  store: AdminModulesStore,
): Promise<T | null> {
  const result = await store.query<{ value: unknown; updated_at: unknown }>(
    "SELECT value, updated_at FROM app_configs WHERE key = $1 LIMIT 1",
    [key],
  );
  const row = result.rows[0];

  if (!row) {
    return null;
  }

  const parsed = parseJsonObject<Record<string, unknown>>(row.value);
  if (!parsed) {
    return null;
  }

  const updatedAt = normalizeTimestamp(row.updated_at);
  return {
    ...parsed,
    ...(updatedAt !== null && parsed.updatedAt === undefined ? { updatedAt } : {}),
  } as T;
}

export async function saveAppConfig<T>(
  key: string,
  value: T,
  updatedAt: string | null,
  store: AdminModulesStore,
): Promise<void> {
  await store.query(
    `INSERT INTO app_configs (key, value, updated_at)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updated_at = EXCLUDED.updated_at`,
    [key, JSON.stringify(value), updatedAt],
  );
}

export async function getStored<T>(key: string, defaults: T, store: AdminModulesStore): Promise<T> {
  const stored = await getAppConfig<Partial<T>>(key, store);
  return { ...defaults, ...stored };
}

export async function saveStored<T extends { updatedAt?: string | null }>(
  key: string,
  value: T,
  store: AdminModulesStore,
): Promise<T> {
  await saveAppConfig(key, value, value.updatedAt ?? null, store);
  return value;
}
