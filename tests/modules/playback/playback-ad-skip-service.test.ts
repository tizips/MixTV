import { describe, expect, it } from "vitest";
import {
  getUserAdSkipSettings,
  PlaybackAdSkipValidationError,
  saveUserAdSkipSetting,
  saveUserSeriesAdSkipConfig,
  saveUserSourceAdSkipRule,
} from "@/modules/playback/server/playback-ad-skip-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("playback-ad-skip-service", () => {
  it("returns empty maps when user has no persisted rules", async () => {
    const store = createFakePgDb({
      playback_ad_skip_rules: [
        {
          user_id: "other-user",
          scope: "source",
          target_key: "alpha",
          config: { enableAutoDetect: false, skipMode: "off", customRanges: [] },
          updated_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    const settings = await getUserAdSkipSettings("user-1", { store });

    expect(settings).toEqual({
      sourceRules: {},
      seriesConfigs: {},
    });
  });

  it("loads and normalizes source rules and series configs scoped to userId", async () => {
    const store = createFakePgDb({
      playback_ad_skip_rules: [
        {
          user_id: "user-1",
          scope: "source",
          target_key: "alpha",
          config: {
            enableAutoDetect: true,
            enableAutoIntroOutro: false,
            skipMode: "manual",
            introSeconds: 85,
            customRanges: [{ id: "r1", start: 10, end: 25, label: "贴片" }],
          },
          updated_at: "2026-01-01T00:00:00.000Z",
        },
        {
          user_id: "user-1",
          scope: "series",
          target_key: "alpha:100",
          config: JSON.stringify({
            introOutroSkipMode: "auto",
            introSeconds: 90,
            outroSeconds: 110,
            customRanges: [],
          }),
          updated_at: "2026-01-01T00:00:00.000Z",
        },
        {
          user_id: "user-2",
          scope: "series",
          target_key: "alpha:200",
          config: { introSeconds: 45, customRanges: [] },
          updated_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    const settings = await getUserAdSkipSettings("user-1", { store });

    expect(settings).toEqual({
      sourceRules: {
        alpha: {
          enableAutoDetect: true,
          enableAutoIntroOutro: false,
          skipMode: "manual",
          introSeconds: 85,
          customRanges: [{ id: "r1", start: 10, end: 25, label: "贴片" }],
        },
      },
      seriesConfigs: {
        "alpha:100": {
          introOutroSkipMode: "auto",
          introSeconds: 90,
          outroSeconds: 110,
          customRanges: [],
        },
      },
    });
  });

  it("upserts source rules and series configs and deletes empty series configs", async () => {
    const store = createFakePgDb();
    const fixedDate = () => new Date("2026-05-10T12:00:00.000Z");

    const savedRule = await saveUserSourceAdSkipRule(
      "user-1",
      "alpha",
      {
        enableAutoDetect: false,
        enableAutoIntroOutro: true,
        skipMode: "manual",
        introSeconds: 60,
        customRanges: [{ id: "ad-1", start: 5, end: 20 }],
      },
      { now: fixedDate, store },
    );

    expect(savedRule).toEqual({
      enableAutoDetect: false,
      enableAutoIntroOutro: true,
      skipMode: "manual",
      introSeconds: 60,
      customRanges: [{ id: "ad-1", start: 5, end: 20 }],
    });

    const savedSeries = await saveUserSeriesAdSkipConfig(
      "user-1",
      "alpha:100",
      {
        introOutroSkipMode: "auto",
        introSeconds: 90,
        outroSeconds: 120,
        customRanges: [],
      },
      { now: fixedDate, store },
    );

    expect(savedSeries).toEqual({
      introOutroSkipMode: "auto",
      introSeconds: 90,
      outroSeconds: 120,
      customRanges: [],
    });
    expect(store.state.playback_ad_skip_rules).toHaveLength(2);

    const clearedSeries = await saveUserSeriesAdSkipConfig(
      "user-1",
      "alpha:100",
      { customRanges: [] },
      { now: fixedDate, store },
    );

    expect(clearedSeries).toEqual({ customRanges: [] });
    expect(store.state.playback_ad_skip_rules).toHaveLength(1);
    expect(store.state.playback_ad_skip_rules[0]?.scope).toBe("source");
  });

  it("validates discriminated payloads in saveUserAdSkipSetting", async () => {
    const store = createFakePgDb();

    const saved = await saveUserAdSkipSetting(
      "user-1",
      {
        scope: "series",
        key: "alpha:100",
        config: {
          introSeconds: 75,
          customRanges: [{ id: "seg-1", start: 120, end: 150, label: "中插" }],
        },
      },
      { store },
    );

    expect(saved).toEqual({
      scope: "series",
      key: "alpha:100",
      config: {
        introSeconds: 75,
        customRanges: [{ id: "seg-1", start: 120, end: 150, label: "中插" }],
      },
    });

    await expect(
      saveUserAdSkipSetting(
        "user-1",
        {
          scope: "source",
          key: "   ",
          rule: { enableAutoDetect: true, skipMode: "auto", customRanges: [] },
        },
        { store },
      ),
    ).rejects.toBeInstanceOf(PlaybackAdSkipValidationError);

    await expect(
      saveUserAdSkipSetting(
        "user-1",
        {
          scope: "source",
          key: "alpha",
          rule: { enableAutoDetect: true, skipMode: "invalid", customRanges: [] },
        },
        { store },
      ),
    ).rejects.toBeInstanceOf(PlaybackAdSkipValidationError);

    await expect(
      saveUserAdSkipSetting(
        "user-1",
        {
          scope: "series",
          key: "alpha:100",
          config: {
            customRanges: [{ id: "bad", start: 30, end: 20 }],
          },
        },
        { store },
      ),
    ).rejects.toThrow("Custom range end must be greater than start.");

    await expect(
      saveUserAdSkipSetting(
        "user-1",
        {
          scope: "source",
          key: "alpha",
          rule: {
            enableAutoDetect: true,
            skipMode: "auto",
            customRanges: [],
            extraField: true,
          },
        },
        { store },
      ),
    ).rejects.toBeInstanceOf(PlaybackAdSkipValidationError);
  });
});
