import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Prisma } from "@prisma/client";

const mockBillFindMany = vi.fn();
const mockBillCount = vi.fn();
const mockEmployeeFindMany = vi.fn();
const mockTableFindMany = vi.fn();
const mockCustomerFindMany = vi.fn();
const mockProductFindMany = vi.fn();

vi.mock("@/server/db/prisma", () => ({
  prisma: {
    bill: {
      findMany: mockBillFindMany,
      count: mockBillCount
    },
    employee: {
      findMany: mockEmployeeFindMany
    },
    clubTable: {
      findMany: mockTableFindMany
    },
    customer: {
      findMany: mockCustomerFindMany
    },
    product: {
      findMany: mockProductFindMany
    }
  }
}));

const { prisma } = await import("@/server/db/prisma");
const { buildBillingCreditAccounts, getBillingPageData } = await import("@/features/billing/queries");

describe("getBillingPageData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProductFindMany.mockResolvedValue([]);
  });

  const mockContext = {
    businessId: "biz_1",
    employeeId: "emp_1",
    employeeName: "Aarav Manager",
    employeeEmail: "aarav@test.com",
    accountType: "MANAGER" as const,
    permissions: ["billing.read", "bills.manage"],
    tenantBranding: { appName: "BB", logoInitials: "BB", businessName: "Test", brandColor: "#12613d", accentColor: "#b98922" },
    scope: { organizationId: null, franchiseeId: null, businessIds: ["biz_1"], selectedBusinessId: "biz_1" },
    mustChangePassword: false
  };

  it("aggregates remaining balances by player or customer name", () => {
    const result = buildBillingCreditAccounts([
      {
        playerTotals: [{ name: "Ajinkya", remainingAmount: 300, lostFrames: 2 }],
        remainingAmount: 300,
        customerName: null
      },
      {
        playerTotals: [],
        remainingAmount: 150,
        customerName: "Ajay"
      },
      {
        playerTotals: [],
        remainingAmount: 50,
        customerName: "Ajinkya"
      }
    ] as never);

    expect(result).toEqual([
      { name: "Ajinkya", remainingAmount: 350, billCount: 2, lostFrames: 2 },
      { name: "Ajay", remainingAmount: 150, billCount: 1, lostFrames: 0 }
    ]);
  });

  it("returns billing records with full details", async () => {
    mockBillFindMany.mockResolvedValue([
      {
        id: "bill_1",
        label: "Bill 1",
        kind: "SESSION",
        status: "CLOSED",
        openedAt: new Date("2026-01-15T10:00:00Z"),
        closedAt: new Date("2026-01-15T11:30:00Z"),
        tableAmountSnapshot: 175,
        itemTotalAmountSnapshot: 140,
        totalAmountSnapshot: 315,
        items: [
          { id: "item_1", nameSnapshot: "Tea", category: "FOOD", quantity: 2, unitPriceAmount: 30, lineTotalAmount: 60 },
          { id: "item_2", nameSnapshot: "Water Bottle", category: "BEVERAGES", quantity: 2, unitPriceAmount: 20, lineTotalAmount: 40 }
        ],
        payments: [],
        session: {
          table: { number: "P1" },
          customer: { name: "Riya Shah", phone: "9876543210" },
          assignedEmployee: { name: "Aarav Manager" },
          startedAt: new Date("2026-01-15T10:00:00Z"),
          actualEndAt: new Date("2026-01-15T11:30:00Z"),
          plannedEndAt: new Date("2026-01-15T11:00:00Z"),
          hourlyRateSnapshot: 400,
          billableSecondsSnapshot: 5400,
          status: "COMPLETED",
          pauses: []
        }
      }
    ]);
    mockBillCount.mockResolvedValue(1);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);
    mockCustomerFindMany.mockResolvedValue([{ id: "customer_riya" }]);

    const result = await getBillingPageData("biz_1", {}, mockContext);

    expect(result.records).toHaveLength(1);
    expect(result.records[0].id).toBe("bill_1");
    expect(result.records[0].totalAmount).toBe(315);
    expect(result.records[0].tableAmount).toBe(175);
    expect(result.records[0].itemTotal).toBe(140);
    expect(result.records[0].tableDurationMinutes).toBe(90);
    expect(result.records[0].tableHourlyRate).toBe(400);
    expect(result.records[0].tableNumber).toBe("P1");
    expect(result.records[0].customerName).toBe("Riya Shah");
    expect(result.records[0].assignedStaffName).toBe("Aarav Manager");
    expect(result.records[0].items).toHaveLength(2);
    expect(result.records[0].items[0].name).toBe("Tea");
    expect(result.records[0].items[0].lineTotal).toBe(60);
    expect(result.total).toBe(1);
  });

  it("searches bills by customer, table, item and receipt label", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { search: "Riya" }, mockContext);

    expect(mockBillFindMany.mock.calls[0]?.[0].where.AND[0].OR).toEqual([
      { label: { contains: "Riya", mode: "insensitive" } },
      { loserPlayer: { name: { contains: "Riya", mode: "insensitive" } } },
      { session: { is: { customerId: { in: ["customer_riya"] } } } },
      { session: { is: { table: { is: { number: { contains: "Riya", mode: "insensitive" } } } } } },
      { items: { some: { nameSnapshot: { contains: "Riya", mode: "insensitive" } } } }
    ]);
  });

  it("searches bills by frame loser name", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);
    mockCustomerFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { search: "Ajinkya" }, mockContext);

    expect(mockBillFindMany.mock.calls[0]?.[0].where.AND[0].OR).toContainEqual({
      loserPlayer: { name: { contains: "Ajinkya", mode: "insensitive" } }
    });
  });

  it("includes live table time in an open session bill using the saved hourly rate", async () => {
    mockBillFindMany.mockResolvedValue([
      {
        id: "open_session_bill",
        label: "Bill 1",
        kind: "SESSION",
        status: "OPEN",
        openedAt: new Date("2026-01-15T10:00:00Z"),
        closedAt: null,
        tableAmountSnapshot: 0,
        itemTotalAmountSnapshot: 0,
        totalAmountSnapshot: 0,
        items: [{ id: "item_1", nameSnapshot: "Tea", category: "FOOD", quantity: 1, unitPriceAmount: 60, lineTotalAmount: 60 }],
        payments: [],
        session: {
          table: { number: "Royal Snooker 1" },
          customer: null,
          assignedEmployee: { name: "Aarav Manager" },
          startedAt: new Date("2026-01-15T10:00:00Z"),
          actualEndAt: null,
          plannedEndAt: new Date("2026-01-15T12:00:00Z"),
          hourlyRateSnapshot: 400,
          billableSecondsSnapshot: 0,
          status: "ACTIVE",
          pauses: []
        }
      }
    ]);
    mockBillCount.mockResolvedValue(1);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    const result = await getBillingPageData(
      "biz_1",
      {},
      mockContext,
      new Date("2026-01-15T11:30:00Z")
    );

    expect(result.records[0]).toMatchObject({
      tableDurationMinutes: 90,
      tableHourlyRate: 400,
      tableAmount: 600,
      itemTotal: 60,
      totalAmount: 660
    });
  });

  it("filters by status when provided", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { status: "OPEN" }, mockContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "OPEN" })
      })
    );
  });

  it("filters by kind when provided", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { kind: "COUNTER" }, mockContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ kind: "COUNTER" })
      })
    );
  });

  it("filters due bills to unpaid and partially paid records", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { kind: "DUE" }, mockContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          paymentStatus: { in: ["UNPAID", "PARTIAL"] }
        })
      })
    );
  });

  it("filters by category", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { category: "FOOD" }, mockContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          items: { some: { category: "FOOD" } }
        })
      })
    );
  });

  it("filters by date range", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { dateFrom: "2026-01-01", dateTo: "2026-01-31" }, mockContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          openedAt: expect.objectContaining({
            gte: expect.any(Date),
            lt: expect.any(Date)
          })
        })
      })
    );
  });

  it("lets STORE_USER see open and closed bills across the store", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    const userContext = {
      ...mockContext,
      accountType: "STORE_USER" as const,
      employeeId: "user_emp"
    };

    await getBillingPageData("biz_1", {}, userContext);

    expect(mockBillFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: "biz_1"
        })
      })
    );
    expect(mockBillFindMany.mock.calls[0]?.[0].where.status).toBeUndefined();
    expect(mockBillFindMany.mock.calls[0]?.[0].where.OR).toBeUndefined();
  });

  it("maps frame loser and running payer totals for session bills", async () => {
    mockBillFindMany.mockResolvedValue([{
      id: "frame_2",
      label: "Bill 2",
      kind: "SESSION",
      status: "CLOSED",
      paymentStatus: "UNPAID",
      openedAt: new Date("2026-01-15T11:00:00Z"),
      closedAt: new Date("2026-01-15T11:30:00Z"),
      frameNumber: 2,
      loserPlayerId: "player_2",
      loserPlayer: { name: "Rahul" },
      tableAmountSnapshot: 175,
      itemTotalAmountSnapshot: 0,
      totalAmountSnapshot: 175,
      items: [],
      payments: [],
      session: {
        table: { number: "P1" },
        customer: null,
        assignedEmployee: { name: "Aarav Manager" },
        startedAt: new Date("2026-01-15T10:00:00Z"),
        actualEndAt: null,
        plannedEndAt: new Date("2026-01-15T12:00:00Z"),
        hourlyRateSnapshot: 350,
        billableSecondsSnapshot: 0,
        status: "ACTIVE",
        pauses: [],
        players: [
          { id: "player_1", name: "Ajinkya", position: 1 },
          { id: "player_2", name: "Rahul", position: 2 }
        ],
        bills: [
          { loserPlayerId: "player_1", totalAmountSnapshot: 160, loserPlayer: { name: "Ajinkya" } },
          { loserPlayerId: "player_2", totalAmountSnapshot: 175, loserPlayer: { name: "Rahul" } }
        ]
      }
    }]);
    mockBillCount.mockResolvedValue(1);

    const result = await getBillingPageData("biz_1", {}, mockContext);

    expect(result.records[0]).toMatchObject({
      frameNumber: 2,
      loserPlayerName: "Rahul",
      playerTotals: [
        { playerId: "player_1", name: "Ajinkya", lostFrames: 1, dueAmount: 160 },
        { playerId: "player_2", name: "Rahul", lostFrames: 1, dueAmount: 175 }
      ]
    });
  });

  it("groups multiple frame bills from one session into one billing record", async () => {
    const session = {
      table: { number: "P1" },
      customer: null,
      assignedEmployee: { name: "Aarav Manager" },
      startedAt: new Date("2026-01-15T10:00:00Z"),
      actualEndAt: new Date("2026-01-15T10:02:00Z"),
      plannedEndAt: new Date("2026-01-15T12:00:00Z"),
      hourlyRateSnapshot: 240,
      billableSecondsSnapshot: 120,
      status: "COMPLETED",
      pauses: [],
      players: [
        { id: "player_1", name: "Ajinkya", position: 1 },
        { id: "player_2", name: "Ajay", position: 2 }
      ],
      bills: [
        { loserPlayerId: "player_1", totalAmountSnapshot: 4, loserPlayer: { name: "Ajinkya" } },
        { loserPlayerId: "player_2", totalAmountSnapshot: 4, loserPlayer: { name: "Ajay" } }
      ]
    };

    const makeFrame = (id: string, frameNumber: number, loserPlayerId: string, loserPlayerName: string, openedAt: string, closedAt: string) => ({
      id,
      sessionId: "session_pool",
      label: `Bill ${frameNumber}`,
      kind: "SESSION" as const,
      status: "CLOSED" as const,
      paymentStatus: "UNPAID" as const,
      openedAt: new Date(openedAt),
      closedAt: new Date(closedAt),
      frameNumber,
      loserPlayerId,
      loserPlayer: { name: loserPlayerName },
      tableAmountSnapshot: 4,
      itemTotalAmountSnapshot: 0,
      totalAmountSnapshot: 4,
      items: [],
      payments: [],
      session
    });

    mockBillFindMany.mockResolvedValue([
      makeFrame("frame_1", 1, "player_1", "Ajinkya", "2026-01-15T10:00:00Z", "2026-01-15T10:01:00Z"),
      makeFrame("frame_2", 2, "player_2", "Ajay", "2026-01-15T10:01:00Z", "2026-01-15T10:02:00Z")
    ]);
    mockBillCount.mockResolvedValue(2);

    const result = await getBillingPageData("biz_1", {}, mockContext);

    expect(result.total).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      totalAmount: 8,
      tableAmount: 8,
      tableDurationSeconds: 120,
      frames: [
        { frameNumber: 1, loserPlayerName: "Ajinkya", totalAmount: 4 },
        { frameNumber: 2, loserPlayerName: "Ajay", totalAmount: 4 }
      ],
      playerTotals: [
        { playerId: "player_1", name: "Ajinkya", lostFrames: 1, dueAmount: 4 },
        { playerId: "player_2", name: "Ajay", lostFrames: 1, dueAmount: 4 }
      ]
    });
  });

  it("returns staff and table options for filters", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(0);
    mockEmployeeFindMany.mockResolvedValue([
      { id: "emp_1", name: "Aarav" },
      { id: "emp_2", name: "Riya" }
    ]);
    mockTableFindMany.mockResolvedValue([
      { id: "tbl_1", number: "P1" },
      { id: "tbl_2", number: "S1" }
    ]);

    const result = await getBillingPageData("biz_1", {}, mockContext);

    expect(result.staffOptions).toEqual([]);
    expect(result.tables).toEqual([]);
  });

  it("paginates grouped billing records after session aggregation", async () => {
    mockBillFindMany.mockResolvedValue([]);
    mockBillCount.mockResolvedValue(100);
    mockEmployeeFindMany.mockResolvedValue([]);
    mockTableFindMany.mockResolvedValue([]);

    await getBillingPageData("biz_1", { page: 2, pageSize: 10 }, mockContext);

    expect(mockBillFindMany.mock.calls[0]?.[0].skip).toBeUndefined();
    expect(mockBillFindMany.mock.calls[0]?.[0].take).toBeUndefined();
  });
});
