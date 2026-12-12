import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  getUserAdSkipSettings,
  PlaybackAdSkipValidationError,
  saveUserAdSkipSetting,
} from "@/modules/playback/server/playback-ad-skip-service";
import { withApiTraffic } from "@/modules/stats";

export const runtime = "nodejs";

function readUserId(session: unknown) {
  if (!session || typeof session !== "object") {
    return "";
  }

  const user = (session as { user?: unknown }).user;
  if (!user || typeof user !== "object") {
    return "";
  }

  const id = (user as { id?: unknown }).id;

  return typeof id === "string" ? id : "";
}

async function readJson(request: Request) {
  try {
    return (await request.json()) as unknown;
  } catch {
    throw new PlaybackAdSkipValidationError("Request body must be valid JSON.");
  }
}

export const GET = withApiTraffic(async function GET() {
  const userId = readUserId(await auth());

  if (!userId) {
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

  try {
    const settings = await getUserAdSkipSettings(userId);
    return NextResponse.json(settings, { status: 200 });
  } catch {
    return NextResponse.json(
      { message: "Failed to load ad skip settings." },
      { status: 500 },
    );
  }
});

export const PUT = withApiTraffic(async function PUT(request: Request) {
  const userId = readUserId(await auth());

  if (!userId) {
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

  try {
    const payload = await readJson(request);
    const setting = await saveUserAdSkipSetting(userId, payload);

    return NextResponse.json({ setting }, { status: 200 });
  } catch (error) {
    if (error instanceof PlaybackAdSkipValidationError) {
      return NextResponse.json({ message: error.message }, { status: 400 });
    }

    return NextResponse.json(
      { message: "Failed to save ad skip settings." },
      { status: 500 },
    );
  }
});
