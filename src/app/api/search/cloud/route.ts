import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import {
  CloudSearchDisabledError,
  CloudSearchUpstreamError,
  CloudSearchValidationError,
  searchCloudResources,
} from "@/modules/search/server/cloud-search-service";
import { addSearchHistory } from "@/modules/search/server/search-history-service";
import { recordApiRequest } from "@/modules/stats";

const encoder = new TextEncoder();

function encodeSseEvent(event: string, data: unknown) {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function getErrorStatus(error: unknown) {
  if (error instanceof CloudSearchValidationError) {
    return 400;
  }

  if (error instanceof CloudSearchDisabledError) {
    return 503;
  }

  if (error instanceof CloudSearchUpstreamError) {
    return 502;
  }

  return 500;
}

function getErrorMessage(error: unknown) {
  if (
    error instanceof CloudSearchValidationError ||
    error instanceof CloudSearchDisabledError ||
    error instanceof CloudSearchUpstreamError
  ) {
    return error.message;
  }

  return "Failed to search cloud resources.";
}

const cloudDriveTypeKeys = [
  "baidu",
  "aliyun",
  "quark",
  "tianyi",
  "uc",
  "mobile",
  "115",
  "123",
  "xunlei",
  "pikpak",
  "guangya",
  "magnet",
  "ed2k",
  "other",
] as const;

const cloudSearchQuerySchema = z.object({
  q: z.string().trim().min(1, "q is required."),
  type: z
    .string()
    .trim()
    .transform((value) => (value === "" ? undefined : value))
    .pipe(z.enum(cloudDriveTypeKeys, { error: "type is invalid." }).optional()),
});

export async function GET(request: Request) {
  const session = await auth();
  const userId = typeof session?.user?.id === "string" ? session.user.id : "";
  const startedAt = performance.now();

  if (!userId) {
    void recordApiRequest({
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      ok: false,
    });
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const parsed = cloudSearchQuerySchema.safeParse({
    q: searchParams.get("q") ?? "",
    type: searchParams.get("type") ?? "",
  });

  if (!parsed.success) {
    void recordApiRequest({
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      ok: false,
    });
    const message = parsed.error.issues[0]?.message ?? "q is required.";
    return NextResponse.json({ message }, { status: 400 });
  }

  const { q: query, type: driveType } = parsed.data;
  const wantsEventStream =
    request.headers.get("accept")?.includes("text/event-stream") ?? false;

  if (!wantsEventStream) {
    try {
      await addSearchHistory(userId, query);

      const result = await searchCloudResources({
        query,
        driveTypes: driveType ? [driveType] : undefined,
      });

      void recordApiRequest({
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        ok: true,
      });

      return NextResponse.json(result);
    } catch (error) {
      void recordApiRequest({
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        ok: false,
      });

      return NextResponse.json(
        { message: getErrorMessage(error) },
        { status: getErrorStatus(error) },
      );
    }
  }

  try {
    await addSearchHistory(userId, query);

    let closed = false;
    const stream = new ReadableStream({
      async start(controller) {
        const safeEnqueue = (event: string, data: unknown) => {
          if (closed || request.signal.aborted) {
            return;
          }

          try {
            controller.enqueue(encodeSseEvent(event, data));
          } catch {
            closed = true;
          }
        };

        try {
          const result = await searchCloudResources(
            {
              query,
              driveTypes: driveType ? [driveType] : undefined,
            },
            {
              signal: request.signal,
              onStart: (summary) => safeEnqueue("start", summary),
              onResult: (batch) => safeEnqueue("result", batch),
            },
          );

          safeEnqueue("complete", result);
          void recordApiRequest({
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
            ok: true,
          });
        } catch (error) {
          if (!request.signal.aborted) {
            safeEnqueue("error", { message: getErrorMessage(error) });
          }
          void recordApiRequest({
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
            ok: false,
          });
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // Stream may already be closed when client aborts.
            }
          }
        }
      },
      cancel() {
        closed = true;
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        "Content-Type": "text/event-stream; charset=utf-8",
      },
    });
  } catch (error) {
    void recordApiRequest({
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      ok: false,
    });

    return NextResponse.json(
      { message: getErrorMessage(error) },
      { status: getErrorStatus(error) },
    );
  }
}
