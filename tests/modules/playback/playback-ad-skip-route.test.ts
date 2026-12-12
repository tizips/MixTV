import { beforeEach, describe, expect, it, vi } from "vitest";
import * as adSkipRoute from "@/app/api/play/ad-skip/route";
import { PlaybackAdSkipValidationError } from "@/modules/playback/server/playback-ad-skip-service";

const authMock = vi.hoisted(() => vi.fn());
const getUserAdSkipSettingsMock = vi.hoisted(() => vi.fn());
const saveUserAdSkipSettingMock = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({
  auth: authMock,
}));

vi.mock("@/modules/playback/server/playback-ad-skip-service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/modules/playback/server/playback-ad-skip-service")>();

  return {
    ...actual,
    getUserAdSkipSettings: getUserAdSkipSettingsMock,
    saveUserAdSkipSetting: saveUserAdSkipSettingMock,
  };
});

function mockSession(userId = "user-1") {
  authMock.mockResolvedValue({
    user: {
      id: userId,
    },
  });
}

describe("playback ad-skip API route", () => {
  beforeEach(() => {
    authMock.mockReset();
    getUserAdSkipSettingsMock.mockReset();
    saveUserAdSkipSettingMock.mockReset();
  });

  it("requires authentication on GET and PUT", async () => {
    authMock.mockResolvedValue(null);

    const getResponse = await adSkipRoute.GET();
    expect(getResponse.status).toBe(401);
    await expect(getResponse.json()).resolves.toEqual({ message: "Unauthorized." });

    const putResponse = await adSkipRoute.PUT(
      new Request("http://localhost/api/play/ad-skip", {
        method: "PUT",
        body: JSON.stringify({}),
      }),
    );
    expect(putResponse.status).toBe(401);
    await expect(putResponse.json()).resolves.toEqual({ message: "Unauthorized." });
  });

  it("loads user ad-skip settings on GET", async () => {
    mockSession();
    getUserAdSkipSettingsMock.mockResolvedValue({
      sourceRules: {
        alpha: {
          enableAutoDetect: true,
          enableAutoIntroOutro: true,
          skipMode: "auto",
          customRanges: [],
        },
      },
      seriesConfigs: {
        "alpha:100": {
          introSeconds: 90,
          customRanges: [],
        },
      },
    });

    const response = await adSkipRoute.GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      sourceRules: {
        alpha: {
          enableAutoDetect: true,
          enableAutoIntroOutro: true,
          skipMode: "auto",
          customRanges: [],
        },
      },
      seriesConfigs: {
        "alpha:100": {
          introSeconds: 90,
          customRanges: [],
        },
      },
    });
    expect(getUserAdSkipSettingsMock).toHaveBeenCalledWith("user-1");
  });

  it("returns 400 on invalid JSON or validation error on PUT", async () => {
    mockSession();

    const invalidJsonResponse = await adSkipRoute.PUT(
      new Request("http://localhost/api/play/ad-skip", {
        method: "PUT",
        body: "{bad json",
      }),
    );
    expect(invalidJsonResponse.status).toBe(400);
    await expect(invalidJsonResponse.json()).resolves.toEqual({
      message: "Request body must be valid JSON.",
    });

    saveUserAdSkipSettingMock.mockRejectedValue(
      new PlaybackAdSkipValidationError("Invalid ad skip settings payload."),
    );

    const validationResponse = await adSkipRoute.PUT(
      new Request("http://localhost/api/play/ad-skip", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "source", key: "alpha", rule: {} }),
      }),
    );
    expect(validationResponse.status).toBe(400);
    await expect(validationResponse.json()).resolves.toEqual({
      message: "Invalid ad skip settings payload.",
    });
  });

  it("saves source and series ad-skip settings on PUT", async () => {
    mockSession();
    const setting = {
      scope: "series",
      key: "alpha:100",
      config: {
        introOutroSkipMode: "auto",
        introSeconds: 88,
        customRanges: [],
      },
    };
    saveUserAdSkipSettingMock.mockResolvedValue(setting);

    const response = await adSkipRoute.PUT(
      new Request("http://localhost/api/play/ad-skip", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(setting),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ setting });
    expect(saveUserAdSkipSettingMock).toHaveBeenCalledWith("user-1", setting);
  });
});
