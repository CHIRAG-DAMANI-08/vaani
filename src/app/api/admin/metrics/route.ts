import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { getAdminLiveMetrics } from "@/lib/admin-metrics";

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const metrics = await getAdminLiveMetrics();
  return NextResponse.json({ metrics });
}
