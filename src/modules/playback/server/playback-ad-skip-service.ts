import { z } from "zod";
import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";
import {
  type SeriesAdSkipConfig,
  type SourceAdSkipRule,
  type UserAdSkipSettings,
  isEmptySeriesAdSkipConfig,
  normalizeSeriesAdSkipConfig,
  normalizeSourceAdSkipRule,
} from "../domain/playback-ad-skip";

export type PlaybackAdSkipStore = DbPort;
export type { UserAdSkipSettings };

export class PlaybackAdSkipValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaybackAdSkipValidationError";
  }
}

export type SavedUserAdSkipSetting =
  | { scope: "source"; key: string; rule: SourceAdSkipRule }
  | { scope: "series"; key: string; config: SeriesAdSkipConfig };

interface PlaybackAdSkipRuleRow {
  scope: unknown;
  target_key: unknown;
  config: unknown;
}

const adSkipModeSchema = z.enum(["auto", "manual", "off"]);

const adSkipRangeSchema = z
  .object({
    id: z.string().trim().min(1),
    start: z.number().finite().min(0),
    end: z.number().finite().min(0),
    label: z.string().trim().optional(),
  })
  .strict()
  .refine((value) => value.end > value.start, {
    message: "Custom range end must be greater than start.",
  });

const sourceAdSkipRuleSchema = z
  .object({
    enableAutoDetect: z.boolean(),
    enableAutoIntroOutro: z.boolean().optional(),
    skipMode: adSkipModeSchema,
    introSeconds: z.number().finite().min(0).optional(),
    outroSeconds: z.number().finite().min(0).optional(),
    customRanges: z.array(adSkipRangeSchema),
  })
  .strict();

const seriesAdSkipConfigSchema = z
  .object({
    skipMode: adSkipModeSchema.optional(),
    introOutroSkipMode: adSkipModeSchema.optional(),
    enableAutoDetect: z.boolean().optional(),
    enableAutoIntroOutro: z.boolean().optional(),
    introSeconds: z.number().finite().min(0).optional(),
    outroSeconds: z.number().finite().min(0).optional(),
    customRanges: z.array(adSkipRangeSchema),
  })
  .strict();

const savePlaybackAdSkipInputSchema = z.discriminatedUnion("scope", [
  z
    .object({
      scope: z.literal("source"),
      key: z.string().trim().min(1),
      rule: sourceAdSkipRuleSchema,
    })
    .strict(),
  z
    .object({
      scope: z.literal("series"),
      key: z.string().trim().min(1),
      config: seriesAdSkipConfigSchema,
    })
    .strict(),
]);

export function createPlaybackAdSkipStore(): PlaybackAdSkipStore {
  return createDbAdapter();
}

function readRequiredKey(value: string, label: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";

  if (!trimmed) {
    throw new PlaybackAdSkipValidationError(`${label} is required.`);
  }

  return trimmed;
}

function parseWithSchema<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new PlaybackAdSkipValidationError(
      firstIssue?.message || "Invalid ad skip settings payload.",
    );
  }

  return parsed.data;
}

function parseRowConfig(rawConfig: unknown): unknown {
  if (typeof rawConfig !== "string") {
    return rawConfig;
  }

  try {
    return JSON.parse(rawConfig) as unknown;
  } catch {
    return null;
  }
}

export async function getUserAdSkipSettings(
  userId: string,
  options: { store?: PlaybackAdSkipStore } = {},
): Promise<UserAdSkipSettings> {
  const normalizedUserId = readRequiredKey(userId, "userId");
  const store = options.store ?? createPlaybackAdSkipStore();
  const result = await store.query<PlaybackAdSkipRuleRow>(
    "SELECT scope, target_key, config FROM playback_ad_skip_rules WHERE user_id = $1",
    [normalizedUserId],
  );

  const sourceRules: Record<string, SourceAdSkipRule> = {};
  const seriesConfigs: Record<string, SeriesAdSkipConfig> = {};

  for (const row of result.rows) {
    const scope = typeof row.scope === "string" ? row.scope.trim() : "";
    const targetKey = typeof row.target_key === "string" ? row.target_key.trim() : "";

    if (!targetKey) {
      continue;
    }

    const parsedConfig = parseRowConfig(row.config);

    if (scope === "source") {
      sourceRules[targetKey] = normalizeSourceAdSkipRule(parsedConfig);
    } else if (scope === "series") {
      const normalizedConfig = normalizeSeriesAdSkipConfig(parsedConfig);

      if (!isEmptySeriesAdSkipConfig(normalizedConfig)) {
        seriesConfigs[targetKey] = normalizedConfig;
      }
    }
  }

  return {
    sourceRules,
    seriesConfigs,
  };
}

export async function saveUserSourceAdSkipRule(
  userId: string,
  sourceKey: string,
  rule: SourceAdSkipRule,
  options: { now?: () => Date; store?: PlaybackAdSkipStore } = {},
): Promise<SourceAdSkipRule> {
  const normalizedUserId = readRequiredKey(userId, "userId");
  const normalizedKey = readRequiredKey(sourceKey, "key");
  const validatedRule = parseWithSchema(sourceAdSkipRuleSchema, rule);
  const normalizedRule = normalizeSourceAdSkipRule(validatedRule);
  const store = options.store ?? createPlaybackAdSkipStore();
  const updatedAt = (options.now?.() ?? new Date()).toISOString();

  await store.query(
    `INSERT INTO playback_ad_skip_rules (user_id, scope, target_key, config, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, scope, target_key) DO UPDATE SET
       config = EXCLUDED.config,
       updated_at = EXCLUDED.updated_at`,
    [
      normalizedUserId,
      "source",
      normalizedKey,
      JSON.stringify(normalizedRule),
      updatedAt,
    ],
  );

  return normalizedRule;
}

export async function saveUserSeriesAdSkipConfig(
  userId: string,
  seriesKey: string,
  config: SeriesAdSkipConfig,
  options: { now?: () => Date; store?: PlaybackAdSkipStore } = {},
): Promise<SeriesAdSkipConfig> {
  const normalizedUserId = readRequiredKey(userId, "userId");
  const normalizedKey = readRequiredKey(seriesKey, "key");
  const validatedConfig = parseWithSchema(seriesAdSkipConfigSchema, config);
  const normalizedConfig = normalizeSeriesAdSkipConfig(validatedConfig);
  const store = options.store ?? createPlaybackAdSkipStore();

  if (isEmptySeriesAdSkipConfig(normalizedConfig)) {
    await store.query(
      "DELETE FROM playback_ad_skip_rules WHERE user_id = $1 AND scope = $2 AND target_key = $3",
      [normalizedUserId, "series", normalizedKey],
    );
    return normalizedConfig;
  }

  const updatedAt = (options.now?.() ?? new Date()).toISOString();

  await store.query(
    `INSERT INTO playback_ad_skip_rules (user_id, scope, target_key, config, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, scope, target_key) DO UPDATE SET
       config = EXCLUDED.config,
       updated_at = EXCLUDED.updated_at`,
    [
      normalizedUserId,
      "series",
      normalizedKey,
      JSON.stringify(normalizedConfig),
      updatedAt,
    ],
  );

  return normalizedConfig;
}

export async function saveUserAdSkipSetting(
  userId: string,
  rawInput: unknown,
  options: { now?: () => Date; store?: PlaybackAdSkipStore } = {},
): Promise<SavedUserAdSkipSetting> {
  const parsed = parseWithSchema(savePlaybackAdSkipInputSchema, rawInput);

  if (parsed.scope === "source") {
    const rule = await saveUserSourceAdSkipRule(userId, parsed.key, parsed.rule, options);
    return {
      scope: "source",
      key: parsed.key,
      rule,
    };
  }

  const config = await saveUserSeriesAdSkipConfig(userId, parsed.key, parsed.config, options);
  return {
    scope: "series",
    key: parsed.key,
    config,
  };
}
