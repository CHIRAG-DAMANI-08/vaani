import { StatusRow } from "./StatusRow";
import { logger } from "@/lib/logger";
import { PipelineMonitor } from "./PipelineMonitor";
import { SessionStats } from "./SessionStats";
import { LiveTranscript } from "./LiveTranscript";
import { PastSessions, type SessionRecord } from "./PastSessions";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { DashboardHeader } from "./DashboardHeader";
import { TestModePanel } from "@/app/components/TestModePanel";
import { auth } from "@clerk/nextjs/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Session } from "@/lib/models/session";

type RawSessionDoc = {
  _id: { toString(): string };
  startedAt: Date | string;
  durationMs?: number;
  estimatedCostINR?: number;
  chunksProcessed?: number;
  activeLanguages?: string[];
  transcript?: string[];
};

export default async function DashboardPage() {
  const { userId } = await auth();
  let cumulative = { totalDurationMs: 0, totalCostINR: 0, totalChunks: 0 };
  let serializedSessions: SessionRecord[] = [];

  if (userId) {
    try {
      await connectToDatabase();

      const stats = await Session.aggregate<{
        totalDurationMs: number;
        totalCostINR: number;
        totalChunks: number;
      }>([
        { $match: { clerkId: userId } },
        {
          $group: {
            _id: null,
            totalDurationMs: { $sum: "$durationMs" },
            totalCostINR: { $sum: "$estimatedCostINR" },
            totalChunks: { $sum: "$chunksProcessed" },
          },
        },
      ]);
      if (stats[0]) cumulative = stats[0];

      const pastSessions = (await Session.find({ clerkId: userId })
        .sort({ startedAt: -1 })
        .limit(10)
        .lean()) as unknown as RawSessionDoc[];

      serializedSessions = pastSessions.map((s) => ({
        _id: s._id.toString(),
        startedAt:
          s.startedAt instanceof Date
            ? s.startedAt.toISOString()
            : String(s.startedAt),
        durationMs: s.durationMs ?? 0,
        estimatedCostINR: s.estimatedCostINR ?? 0,
        chunksProcessed: s.chunksProcessed ?? 0,
        activeLanguages: Array.isArray(s.activeLanguages) ? s.activeLanguages : [],
        transcript: Array.isArray(s.transcript) ? s.transcript : [],
      }));
    } catch (err) {
      logger.error({ err }, "Dashboard data fetch failed");
    }
  }

  const hoursTranslated = Math.floor(cumulative.totalDurationMs / 3600000);
  const totalCost = cumulative.totalCostINR.toFixed(2);

  return (
    <div className="space-y-8">
      <DashboardHeader hoursTranslated={hoursTranslated} totalCost={totalCost} />

      <StatusRow />

      <PipelineMonitor />

      <TestModePanel />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 min-h-[300px]">
          <LiveTranscript />
        </div>
        <div className="lg:col-span-2 min-h-[300px]">
          <SessionStats />
        </div>
      </div>

      <AnalyticsPanel
        totalDurationMs={cumulative.totalDurationMs}
        totalCostINR={cumulative.totalCostINR}
        totalChunks={cumulative.totalChunks}
        sessions={serializedSessions}
      />

      <PastSessions sessions={serializedSessions.slice(0, 5)} />
    </div>
  );
}
