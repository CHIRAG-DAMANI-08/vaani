import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { Session } from "@/lib/models/session";
import { Channel } from "@/lib/models/channel";
import { BetaApplication } from "@/lib/models/beta-application";
import { sessionManager } from "@/lib/stream-session";
import { logger } from "@/lib/logger";

export interface AdminLiveMetrics {
  databaseConnected: boolean;
  checkedAt: string;
  liveSessions: number;
  liveLanguageChannels: number;
  activeStreamers7d: number;
  avgLatencyMs: number | null;
  sarvamSpendMtdINR: number;
  chunksProcessedTotal: number;
  enabledChannelsCount: number;
  applications: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
  };
}

/**
 * Computes real-time platform telemetry from in-memory active sessions
 * (`sessionManager`) and persisted MongoDB collections.
 */
export async function getAdminLiveMetrics(): Promise<AdminLiveMetrics> {
  const live = sessionManager.getActiveSessionsSummary();
  const checkedAt = new Date().toISOString();

  let databaseConnected = false;
  let activeStreamers7d = live.activeUserIds.length;
  let sarvamSpendMtdINR = live.liveSpendINR;
  let chunksProcessedTotal = live.liveChunksProcessed;
  let enabledChannelsCount = 0;
  const applications = {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  };

  try {
    await connectToDatabase();
    databaseConnected = mongoose.connection.readyState === 1;

    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [
      recentStreamers,
      mtdSpendAgg,
      allChunksAgg,
      enabledChannels,
      appCountsAgg,
    ] = await Promise.all([
      Session.distinct("clerkId", { startedAt: { $gte: sevenDaysAgo } }),
      Session.aggregate<{ total: number }>([
        { $match: { startedAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: "$estimatedCostINR" } } },
      ]),
      Session.aggregate<{ total: number }>([
        { $group: { _id: null, total: { $sum: "$chunksProcessed" } } },
      ]),
      Channel.countDocuments({ enabled: true }),
      BetaApplication.aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    const uniqueStreamers = new Set<string>([
      ...recentStreamers.map(String),
      ...live.activeUserIds,
    ]);
    activeStreamers7d = uniqueStreamers.size;
    sarvamSpendMtdINR = Math.round(((mtdSpendAgg[0]?.total ?? 0) + live.liveSpendINR) * 100) / 100;
    chunksProcessedTotal = (allChunksAgg[0]?.total ?? 0) + live.liveChunksProcessed;
    enabledChannelsCount = enabledChannels;

    for (const row of appCountsAgg) {
      applications.total += row.count;
      if (row._id === "approved") applications.approved += row.count;
      else if (row._id === "rejected") applications.rejected += row.count;
      else applications.pending += row.count;
    }
  } catch (err) {
    logger.error({ err }, "Failed to compute live admin metrics");
  }

  return {
    databaseConnected,
    checkedAt,
    liveSessions: live.liveSessionCount,
    liveLanguageChannels: live.liveLanguageChannels,
    activeStreamers7d,
    avgLatencyMs: live.avgLatencyMs,
    sarvamSpendMtdINR,
    chunksProcessedTotal,
    enabledChannelsCount,
    applications,
  };
}
