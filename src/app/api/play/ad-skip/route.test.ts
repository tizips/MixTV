import { describe, expect, it, vi } from "vitest";
import { runtime } from "./route";

vi.mock("@/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/modules/playback/server/playback-ad-skip-service", () => ({
  PlaybackAdSkipValidationError: class PlaybackAdSkipValidationError extends Error {},
  getUserAdSkipSettings: vi.fn(),
  saveUserAdSkipSetting: vi.fn(),
}));

vi.mock("@/modules/stats", () => ({
  withApiTraffic: (handler: unknown) => handler,
}));

describe("/api/play/ad-skip route", () => {
  it("uses the Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
  });
});
