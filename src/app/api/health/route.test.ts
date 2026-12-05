import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/mongodb", () => ({
  connectToDatabase: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(() => ({ allowed: true, remainingMs: 0 })),
}));
vi.mock("@/lib/stream-session", () => ({
  sessionManager: {
    getActiveSessionsSummary: vi.fn(() => ({
      liveSessionCount: 2,
      liveLanguageChannels: 4,
      liveChunksProcessed: 10,
      liveSpendINR: 1.5,
      avgLatencyMs: 850,
      activeUserIds: ["u1", "u2"],
    })),
  },
}));

import { connectToDatabase } from "@/lib/mongodb";
import { GET } from "./route";

describe("/api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 with healthy status and activeStreams when DB connects", async () => {
    (connectToDatabase as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const res = await GET(new Request("http://localhost/api/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("healthy");
    expect(body.activeStreams).toBe(2);
    expect(body.services.database).toBe("connected");
  });

  it("returns 503 when DB connection fails", async () => {
    (connectToDatabase as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("DB down")
    );
    const res = await GET(new Request("http://localhost/api/health"));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("unhealthy");
  });
});
