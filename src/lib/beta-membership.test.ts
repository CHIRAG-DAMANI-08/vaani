// src/lib/beta-membership.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireMembershipForLayout, requireMembership, claimMembership } from "./beta-membership";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));
vi.mock("@/lib/mongodb", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/models/beta-membership", () => ({
  BetaMembership: {
    findOne: vi.fn(() => ({ lean: vi.fn().mockResolvedValue(null) })),
    updateOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
  },
}));
vi.mock("@/lib/models/beta-application", () => ({
  BetaApplication: {
    findOne: vi.fn(() => ({ lean: vi.fn().mockResolvedValue(null) })),
  },
}));

import { auth, currentUser } from "@clerk/nextjs/server";
import { BetaMembership } from "@/lib/models/beta-membership";
import { BetaApplication } from "@/lib/models/beta-application";
import { redirect } from "next/navigation";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

const authMock = vi.mocked(auth);
const currentUserMock = vi.mocked(currentUser);
const findOneMock = vi.mocked(BetaMembership.findOne);
const updateOneMock = vi.mocked(BetaMembership.updateOne);

describe("beta-membership guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockFindOneResult(result: unknown) {
    findOneMock.mockReturnValue({
      lean: vi.fn().mockResolvedValue(result),
    } as unknown as ReturnType<typeof BetaMembership.findOne>);
  }

  it("requireMembershipForLayout redirects if no userId", async () => {
    authMock.mockResolvedValue({ userId: null } as unknown as Awaited<ReturnType<typeof auth>>);
    await requireMembershipForLayout();
    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("requireMembershipForLayout redirects if no membership", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    mockFindOneResult(null);
    await requireMembershipForLayout();
    expect(redirect).toHaveBeenCalledWith("/beta/pending");
  });

  it("requireMembershipForLayout returns membership if approved", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    const mockMembership = { clerkUserId: "clerk_123", status: "approved", applicationEmail: "a@b.com" };
    mockFindOneResult(mockMembership);
    const r = await requireMembershipForLayout();
    expect(r).toEqual(mockMembership);
  });

  it("requireMembership returns null if no auth", async () => {
    authMock.mockResolvedValue({ userId: null } as unknown as Awaited<ReturnType<typeof auth>>);
    const r = await requireMembership();
    expect(r).toBeNull();
  });

  it("requireMembership returns null if membership not approved", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    mockFindOneResult({ status: "pending" });
    const r = await requireMembership();
    expect(r).toBeNull();
  });

  it("requireMembership queries BetaApplication with status approved only", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    mockFindOneResult(null);
    currentUserMock.mockResolvedValue({
      primaryEmailAddress: { emailAddress: "pending@example.com" },
    } as unknown as Awaited<ReturnType<typeof currentUser>>);
    await requireMembership();
    expect(BetaApplication.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ status: "approved" })
    );
  });

  it("claimMembership returns 401 if no auth", async () => {
    authMock.mockResolvedValue({ userId: null } as unknown as Awaited<ReturnType<typeof auth>>);
    const r = await claimMembership("", "");
    expect("status" in r && r.status).toBe(401);
  });

  it("claimMembership returns 400 if no clerk email", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    currentUserMock.mockResolvedValue({
      primaryEmailAddress: null,
    } as unknown as Awaited<ReturnType<typeof currentUser>>);
    const r = await claimMembership("clerk_123", "");
    expect("status" in r && r.status).toBe(400);
  });

  it("claimMembership stamps clerkUserId on match", async () => {
    authMock.mockResolvedValue({ userId: "clerk_123" } as unknown as Awaited<ReturnType<typeof auth>>);
    currentUserMock.mockResolvedValue({
      primaryEmailAddress: { emailAddress: "approved@example.com" },
    } as unknown as Awaited<ReturnType<typeof currentUser>>);
    findOneMock.mockResolvedValue({
      _id: "m1",
      applicationEmail: "approved@example.com",
      status: "approved",
      clerkUserId: null,
    } as unknown as Awaited<ReturnType<typeof BetaMembership.findOne>>);
    updateOneMock.mockResolvedValue({
      modifiedCount: 1,
    } as unknown as Awaited<ReturnType<typeof BetaMembership.updateOne>>);
    const r = await claimMembership("clerk_123", "approved@example.com");
    expect("ok" in r && r.ok).toBe(true);
    expect(BetaMembership.updateOne).toHaveBeenCalledWith(
      { _id: "m1" },
      expect.objectContaining({ $set: expect.objectContaining({ clerkUserId: "clerk_123" }) })
    );
  });

  it("claimMembership returns 409 on conflicting clerkUserId", async () => {
    authMock.mockResolvedValue({ userId: "clerk_999" } as unknown as Awaited<ReturnType<typeof auth>>);
    currentUserMock.mockResolvedValue({
      primaryEmailAddress: { emailAddress: "approved@example.com" },
    } as unknown as Awaited<ReturnType<typeof currentUser>>);
    findOneMock.mockResolvedValue({
      _id: "m1",
      applicationEmail: "approved@example.com",
      status: "approved",
      clerkUserId: "clerk_123",
    } as unknown as Awaited<ReturnType<typeof BetaMembership.findOne>>);
    updateOneMock.mockResolvedValue({
      modifiedCount: 1,
    } as unknown as Awaited<ReturnType<typeof BetaMembership.updateOne>>);
    const r = await claimMembership("clerk_999", "approved@example.com");
    expect("status" in r && r.status).toBe(409);
    expect(BetaMembership.updateOne).toHaveBeenCalledWith(
      { _id: "m1" },
      expect.objectContaining({
        $set: expect.objectContaining({
          conflictFlaggedAt: expect.any(Date),
          conflictingClerkUserId: "clerk_999",
        }),
      })
    );
  });
});
