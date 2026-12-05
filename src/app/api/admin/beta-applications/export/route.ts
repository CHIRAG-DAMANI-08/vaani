import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { connectToDatabase } from "@/lib/mongodb";
import { BetaApplication } from "@/lib/models/beta-application";
import { buildBetaApplicationQuery, normalizeBetaStatus } from "@/lib/beta-application-admin";

export async function GET(req: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const status = normalizeBetaStatus(searchParams.get("status"));
    const search = searchParams.get("search") ?? "";

    await connectToDatabase();
    const applications = await BetaApplication.find(buildBetaApplicationQuery({ status, search })).sort({ createdAt: -1 }).lean();

    type ExportApp = {
      _id?: { toString(): string };
      name?: string;
      email?: string;
      status?: string;
      interests?: string[];
      createdAt?: Date | string;
    };

    const csvRows = [
      ["id", "name", "email", "status", "interests", "createdAt"],
      ...(applications as unknown as ExportApp[]).map((app) => [
        String(app._id ?? ""),
        String(app.name ?? ""),
        String(app.email ?? ""),
        String(app.status ?? ""),
        Array.isArray(app.interests) ? app.interests.join("|") : "",
        app.createdAt ? new Date(app.createdAt).toISOString() : "",
      ]),
    ];

    const csv = csvRows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="beta-applications-${new Date().toISOString().split("T")[0]}.csv"`,
      },
    });
  } catch (error) {
    console.error("Export beta applications failed", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}