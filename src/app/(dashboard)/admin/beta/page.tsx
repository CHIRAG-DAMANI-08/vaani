import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { connectToDatabase } from "@/lib/mongodb";
import { BetaApplication } from "@/lib/models/beta-application";
import { getAdminLiveMetrics } from "@/lib/admin-metrics";
import { AdminDashboardOverview } from "@/app/components/admin/AdminDashboardOverview";

export const dynamic = "force-dynamic";

export default async function AdminBetaPage() {
  const admin = await requireAdmin();
  if (!admin) {
    redirect("/dashboard");
  }

  await connectToDatabase();
  const [rawApps, initialMetrics] = await Promise.all([
    BetaApplication.find({}).sort({ createdAt: -1 }).limit(100).lean(),
    getAdminLiveMetrics(),
  ]);

  type RawBetaApplication = {
    _id: { toString(): string };
    email: string;
    name?: string | null;
    interests?: string[];
    youtubeChannel?: string | null;
    channelTitle?: string | null;
    subscriberCount?: string | null;
    channelAvatar?: string | null;
    obsSetup?: "using_obs" | "needs_guide";
    sarvamPreference?: "need_key" | "bring_own";
    reason?: string | null;
    streamFrequency?: string | null;
    status?: "pending" | "approved" | "rejected" | "review";
    createdAt?: Date | string;
  };

  const initialApplications = (rawApps as unknown as RawBetaApplication[]).map((doc) => ({
    _id: doc._id.toString(),
    email: doc.email,
    name: doc.name || undefined,
    interests: doc.interests || [],
    youtubeChannel: doc.youtubeChannel || undefined,
    channelTitle: doc.channelTitle || undefined,
    subscriberCount: doc.subscriberCount || undefined,
    channelAvatar: doc.channelAvatar || undefined,
    obsSetup: doc.obsSetup || "using_obs",
    sarvamPreference: doc.sarvamPreference || "need_key",
    reason: doc.reason || undefined,
    streamFrequency: doc.streamFrequency || undefined,
    status: doc.status || "pending",
    createdAt: doc.createdAt
      ? doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : String(doc.createdAt)
      : new Date().toISOString(),
  }));

  return (
    <AdminDashboardOverview
      initialApplications={initialApplications}
      initialMetrics={initialMetrics}
    />
  );
}
