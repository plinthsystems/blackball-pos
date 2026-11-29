import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken } from "@/server/auth/auth-service";
import { getCurrentEmployeeContext } from "@/server/auth/current-employee";
import { withEnv } from "./support/request-helpers";

const mocks = vi.hoisted(() => ({
  employeeFindFirst: vi.fn(),
  headers: vi.fn(),
  cookies: vi.fn()
}));

vi.mock("@/server/db/prisma", () => ({
  prisma: {
    employee: { findFirst: mocks.employeeFindFirst },
    business: { findUnique: vi.fn() }
  }
}));

vi.mock("next/headers", () => ({
  headers: mocks.headers,
  cookies: mocks.cookies
}));

const AUTH_SECRET = "current-employee-session-test-secret-0123456789";

function employeeFixture(updatedAt: Date) {
  return {
    id: "emp_1",
    businessId: "biz_1",
    organizationId: null,
    franchiseeId: null,
    name: "The Nine Admin",
    email: "ajinkyamoghe2@gmail.com",
    accountType: "STORE_OWNER",
    mustChangePassword: false,
    updatedAt,
    organization: null,
    franchisee: null,
    business: {
      id: "biz_1",
      name: "The Nine",
      slug: "the-nine",
      franchiseeId: null,
      settings: {
        appName: "The Nine",
        logoInitials: "TN",
        brandColor: "#12613d",
        accentColor: "#b98922"
      }
    },
    roles: []
  };
}

describe("current employee session revocation", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET = AUTH_SECRET;
  });

  beforeEach(() => {
    mocks.employeeFindFirst.mockReset();
    mocks.headers.mockResolvedValue(new Headers());
  });

  it("denies a session created before the employee record was updated", async () => {
    await withEnv({ NODE_ENV: "production" }, async () => {
      const now = Date.now();
      vi.useFakeTimers();
      try {
        vi.setSystemTime(now - 10_000);
        const token = createSessionToken({
          employeeId: "emp_1",
          email: "ajinkyamoghe2@gmail.com",
          accountType: "STORE_OWNER",
          businessId: "biz_1",
          storeSlug: "the-nine"
        });
        vi.setSystemTime(now);
        mocks.cookies.mockResolvedValue({
          get: (name: string) => name === "auth_session" ? { value: token } : undefined
        });
        mocks.employeeFindFirst.mockResolvedValue(employeeFixture(new Date(now - 5_000)));

        const context = await getCurrentEmployeeContext();

        expect(context.employeeId).toBe("");
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
