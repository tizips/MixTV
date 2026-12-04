import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePgDb } from "../../../../tests/helpers/fake-pg-db";

const fakeDbRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createFakePgDb> | null }));

vi.mock("@/infrastructure/db/db-adapter", () => ({
  createDbAdapter: () => {
    if (!fakeDbRef.current) {
      throw new Error("fakeDb not initialized");
    }
    return fakeDbRef.current;
  },
}));

import {
  formatDurationMs,
  getTrafficSnapshot,
  recordApiRequest,
  recordPageVisit,
  recordThirdPartyRequest,
  resetStatsStoreForTest,
} from "./stats-service";

beforeEach(() => {
  fakeDbRef.current = createFakePgDb();
  vi.stubEnv("NODE_ENV", "production");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-05-16T10:20:30.000Z"));
  resetStatsStoreForTest();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("stats-service", () => {
  it("records page visits in the current minute bucket", async () => {
    await recordPageVisit();

    expect(fakeDbRef.current?.queryMock).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO traffic_stats"),
      [
        "2026-05-16",
        "10:20",
        "page",
        1,
        0,
        0,
        0,
        "2026-05-24T10:20:30.000Z",
      ],
    );
  });

  it("records api and third-party request durations", async () => {
    await recordApiRequest({ durationMs: 123, ok: true });
    await recordThirdPartyRequest({ durationMs: 456, ok: false });

    const snapshot = await getTrafficSnapshot();

    expect(snapshot.minuteKey).toBe("2026-05-16 10:20");
    expect(snapshot.api).toEqual({
      averageDurationMs: 123,
      count: 1,
      failCount: 0,
      successCount: 1,
      totalDurationMs: 123,
    });
    expect(snapshot.thirdParty).toEqual({
      averageDurationMs: 456,
      count: 1,
      failCount: 1,
      successCount: 0,
      totalDurationMs: 456,
    });
  });

  it("reads the current minute snapshot from traffic_stats", async () => {
    await recordPageVisit({ durationMs: 2000 });
    await recordPageVisit({ durationMs: 2500 });
    await recordApiRequest({ durationMs: 300, ok: true });
    await recordApiRequest({ durationMs: 600, ok: false });

    const snapshot = await getTrafficSnapshot();

    expect(snapshot.minuteKey).toBe("2026-05-16 10:20");
    expect(snapshot.page).toEqual({
      averageDurationMs: 2250,
      count: 2,
      failCount: 0,
      successCount: 0,
      totalDurationMs: 4500,
    });
    expect(snapshot.api).toEqual({
      averageDurationMs: 450,
      count: 2,
      failCount: 1,
      successCount: 1,
      totalDurationMs: 900,
    });
  });

  it("formats durations for the admin dashboard", () => {
    expect(formatDurationMs(0)).toBe("0ms");
    expect(formatDurationMs(850)).toBe("850ms");
    expect(formatDurationMs(1250)).toBe("1.25s");
  });
});
