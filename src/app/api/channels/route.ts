import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { auth } from "@clerk/nextjs/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Channel, SUPPORTED_LANGUAGES } from "@/lib/models/channel";
import { LANG_BY_ID } from "@/lib/language-registry";
import { validateCSRF } from "@/lib/csrf";
import { encryptKey } from "@/lib/encryption";
import { isValidPace, normalizeSpeaker } from "@/lib/tts-config";
import { notifyChannelConfigChanged } from "@/lib/live-session-hooks";

/**
 * GET /api/channels
 * Returns all channels for the authenticated user.
 */
export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    await connectToDatabase();
    const userChannels = await Channel.find({ clerkId: userId }).lean();

    const channels = SUPPORTED_LANGUAGES.map((lang) => {
      const saved = userChannels.find(
        (ch: Record<string, unknown>) => ch.languageId === lang.id
      );
      const reg = LANG_BY_ID[lang.id];
      return {
        id: lang.id,
        name: lang.name,
        script: lang.script,
        color: lang.color,
        defaultSpeaker: reg?.defaultSpeaker ?? "shubh",
        enabled: saved?.enabled || false,
        configured: !!saved?.rtmpKey,
        rtmpUrl: saved?.rtmpUrl || null,
        hasRtmpKey: !!saved?.rtmpKey,
        ttsSpeaker: typeof saved?.ttsSpeaker === "string" ? saved.ttsSpeaker : null,
        ttsPace: typeof saved?.ttsPace === "number" ? saved.ttsPace : null,
        updatedAt: saved?.updatedAt || null,
      };
    });

    return NextResponse.json({ channels }, { status: 200 });
  } catch (error) {
    logger.error({ err: error, userId }, "Channels GET failed");
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Something went wrong." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/channels
 * Create or update a channel for the authenticated user.
 * Body: { languageId, rtmpKey?, rtmpUrl?, enabled?, ttsSpeaker?, ttsPace? }
 */
export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  if (!(await validateCSRF(request))) {
    return NextResponse.json({ error: "CSRF_FAILED" }, { status: 403 });
  }

  let body: {
    languageId?: string;
    rtmpKey?: string | null;
    rtmpUrl?: string | null;
    enabled?: boolean;
    ttsSpeaker?: string | null;
    ttsPace?: number | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_BODY", message: "Invalid request body." },
      { status: 400 }
    );
  }

  const { languageId, rtmpKey, rtmpUrl, enabled, ttsSpeaker, ttsPace } = body;

  const lang = SUPPORTED_LANGUAGES.find((l) => l.id === languageId);
  if (!lang) {
    return NextResponse.json(
      { error: "INVALID_LANGUAGE", message: "Unsupported language." },
      { status: 400 }
    );
  }

  // Validate optional per-channel speaker (null/"" means inherit global default)
  let resolvedSpeaker: string | null | undefined = undefined;
  if (ttsSpeaker !== undefined) {
    if (ttsSpeaker === null || ttsSpeaker === "") {
      resolvedSpeaker = null;
    } else {
      const valid = normalizeSpeaker(ttsSpeaker);
      if (!valid) {
        return NextResponse.json(
          { error: "INVALID_SPEAKER", message: "Unsupported bulbul:v3 speaker." },
          { status: 400 }
        );
      }
      resolvedSpeaker = valid;
    }
  }

  // Validate optional per-channel pace (null means inherit global default; otherwise 0.5-2.0)
  let resolvedPace: number | null | undefined = undefined;
  if (ttsPace !== undefined) {
    if (ttsPace === null) {
      resolvedPace = null;
    } else if (!isValidPace(ttsPace)) {
      return NextResponse.json(
        { error: "INVALID_PACE", message: "ttsPace must be a number between 0.5 and 2.0." },
        { status: 400 }
      );
    } else {
      resolvedPace = Math.round(ttsPace * 10) / 10;
    }
  }

  try {
    await connectToDatabase();

    const updateData: Record<string, unknown> = {
      clerkId: userId,
      languageId: lang.id,
      languageName: lang.name,
      script: lang.script,
    };

    if (rtmpKey !== undefined) {
      updateData.rtmpKey = rtmpKey ? encryptKey(rtmpKey) : null;
    }
    if (rtmpUrl !== undefined) {
      if (rtmpUrl) {
        try {
          const parsed = new URL(rtmpUrl);
          if (parsed.protocol !== "rtmp:" && parsed.protocol !== "rtmps:") {
            return NextResponse.json(
              { error: "INVALID_URL", message: "rtmpUrl must use rtmp:// or rtmps://" },
              { status: 400 }
            );
          }
        } catch {
          return NextResponse.json(
            { error: "INVALID_URL", message: "rtmpUrl is not a valid URL" },
            { status: 400 }
          );
        }
      }
      updateData.rtmpUrl = rtmpUrl || null;
    }
    if (enabled !== undefined) updateData.enabled = enabled;
    if (resolvedSpeaker !== undefined) updateData.ttsSpeaker = resolvedSpeaker;
    if (resolvedPace !== undefined) updateData.ttsPace = resolvedPace;

    const channel = await Channel.findOneAndUpdate(
      { clerkId: userId, languageId: lang.id },
      updateData,
      { upsert: true, new: true }
    );

    logger.info({ userId, languageId: lang.id }, "Channel upserted");

    // Immediately bust cache & hot-reload per-language streamers mid-stream
    await notifyChannelConfigChanged(userId);

    return NextResponse.json(
      {
        success: true,
        channel: {
          id: channel.languageId,
          name: channel.languageName,
          script: channel.script,
          enabled: channel.enabled,
          configured: !!channel.rtmpKey,
          hasRtmpKey: !!channel.rtmpKey,
          rtmpUrl: channel.rtmpUrl || null,
          ttsSpeaker: channel.ttsSpeaker ?? null,
          ttsPace: channel.ttsPace ?? null,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error({ err: error, userId }, "Channels POST failed");
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Something went wrong." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/channels
 * Remove a channel for the authenticated user.
 * Body: { languageId }
 */
export async function DELETE(request: Request) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  if (!(await validateCSRF(request))) {
    return NextResponse.json({ error: "CSRF_FAILED" }, { status: 403 });
  }

  let body: { languageId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_BODY", message: "Invalid request body." },
      { status: 400 }
    );
  }

  if (!body.languageId) {
    return NextResponse.json(
      { error: "MISSING_LANGUAGE", message: "languageId is required." },
      { status: 400 }
    );
  }

  try {
    await connectToDatabase();
    await Channel.findOneAndDelete({
      clerkId: userId,
      languageId: body.languageId,
    });

    logger.info({ userId, languageId: body.languageId }, "Channel deleted");

    await notifyChannelConfigChanged(userId);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    logger.error({ err: error, userId }, "Channels DELETE failed");
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Something went wrong." },
      { status: 500 }
    );
  }
}
