import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { connectToDatabase } from "@/lib/mongodb";
import { rateLimit } from "@/lib/rate-limit";
import { sessionManager } from "@/lib/stream-session";
import ffmpegPath from "ffmpeg-static";

export async function GET(req: Request) {
  // Rate limit: 60 per minute per IP
  const ip = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown";
  const rl = rateLimit(`health:${ip}`, { maxRequests: 60, windowMs: 60 * 1000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "RATE_LIMIT_EXCEEDED" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.remainingMs / 1000)) } }
    );
  }

  try {
    await connectToDatabase();
    const summary = sessionManager.getActiveSessionsSummary();

    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        services: {
          database: "connected",
          web: "running",
          ffmpeg: ffmpegPath ? "available" : "system-fallback",
        },
        activeStreams: summary.liveSessionCount,
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error({ err: error }, "Health check failed");
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: "Database connection failed",
      },
      { status: 503 }
    );
  }
}
