import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLiveTableBoard,
  getOpenCounterBills,
  getProductOptions
} from "@/features/live-tables/queries";

const mocks = vi.hoisted(() => {
  const model = (): Record<string, ReturnType<typeof vi.fn>> => ({
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn()
  });
  return {
    prisma: {
      clubTable: model(),
      tablePricing: model(),
      session: model(),
      bill: model(),
      businessSettings: model(),
      business: model(),
      booking: model(),
      product: model()
    }
  };
});

vi.mock("@/server/db/prisma", () => ({ prisma: mocks.prisma }));

const settings = {
  businessId: "biz-1",
  bookingEnabled: true,
  requireConfirmation: false,
  bookingBufferMinutes: 10,
  bookingMinLeadMinutes: 0,
  bookingOpenHour: 9,
  bookingCloseHour: 23,
  bookingCloseNextDay: false,
  paymentProvider: "NONE",
  bookingAdvanceAmount: 0
};

/** Board math is timezone- and clock-sensitive; pin UTC and a fixed "now". */
beforeAll(() => {
  process.env.TZ = "UTC";
});
afterAll(() => {
  delete process.env.TZ;
});

describe("getLiveTableBoard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-17T12:00:00.000Z"));
    mocks.prisma.clubTable.findMany.mockReset();
    mocks.prisma.tablePricing.findMany.mockReset();
    mocks.prisma.tablePricing.findMany.mockResolvedValue([]);
    mocks.prisma.session.findMany.mockReset();
    mocks.prisma.session.findMany.mockResolvedValue([]);
    mocks.prisma.bill.findMany.mockReset();
    mocks.prisma.bill.findMany.mockResolvedValue([]);
    mocks.prisma.businessSettings.findUnique.mockReset();
    mocks.prisma.businessSettings.findUnique.mockResolvedValue(settings);
    mocks.prisma.business.count.mockReset();
    mocks.prisma.business.count.mockResolvedValue(1);
    mocks.prisma.booking.findMany.mockReset();
    mocks.prisma.booking.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns an empty board for a business without tables", async () => {
    mocks.prisma.clubTable.findMany.mockResolvedValue([]);

    const board = await getLiveTableBoard("biz-1");

    expect(board).toEqual([]);
    expect(mocks.prisma.clubTable.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: "biz-1", active: true },
        orderBy: [{ gameType: "asc" }, { number: "asc" }]
      })
    );
    expect(mocks.prisma.session.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: "biz-1", status: "COMPLETED" },
        orderBy: { actualEndAt: "desc" },
        take: 25
      })
    );
  });

  it("maps an active session with its running bill and summary math", async () => {
    mocks.prisma.clubTable.findMany.mockResolvedValue([
      {
        id: "t1",
        number: "Royal 1",
        gameType: "SNOOKER",
        pricingGroup: "royal",
        status: "OCCUPIED",
        sessions: [
          {
            id: "s1",
            status: "ACTIVE",
            startedAt: new Date("2026-08-17T10:00:00.000Z"),
            plannedEndAt: new Date("2026-08-17T11:00:00.000Z"),
            hourlyRateSnapshot: 350,
            billableSecondsSnapshot: 0,
            ps5MemberCount: null,
            customer: { name: "Alice" },
            assignedEmployee: { name: "Ram" },
            players: [
              { id: "p1", name: "Ajinkya", position: 1 },
              { id: "p2", name: "Rahul", position: 2 }
            ],
            bills: [
              {
                id: "b1",
                label: "Bill 1",
                openedAt: new Date("2026-08-17T10:00:00.000Z"),
                closedAt: null,
                status: "OPEN",
                frameNumber: 2,
                loserPlayerId: null,
                loserPlayer: null,
                totalAmountSnapshot: 0,
                items: [
                  {
                    id: "bi1",
                    nameSnapshot: "Chai",
                    category: "FOOD",
                    quantity: 2,
                    unitPriceAmount: 30,
                    lineTotalAmount: 60
                  }
                ]
              },
              {
                id: "b0",
                label: "Bill 1",
                openedAt: new Date("2026-08-17T09:00:00.000Z"),
                closedAt: new Date("2026-08-17T09:30:00.000Z"),
                status: "CLOSED",
                frameNumber: 1,
                loserPlayerId: "p2",
                loserPlayer: { name: "Rahul" },
                tableAmountSnapshot: 360,
                itemTotalAmountSnapshot: 0,
                totalAmountSnapshot: 360,
                items: []
              }
            ]
          }
        ]
      }
    ]);
    mocks.prisma.tablePricing.findMany.mockResolvedValue([
      { gameType: "SNOOKER", pricingGroup: "royal", priceAmount: 350 }
    ]);

    const board = await getLiveTableBoard("biz-1");

    expect(board).toHaveLength(1);
    const card = board[0];
    expect(card?.id).toBe("t1");
    expect(card?.hourlyRate).toBe(350);
    expect(card?.recentBill).toBeNull();
    expect(card?.upcomingBooking).toBeNull();
    expect(card?.currentSession).toMatchObject({
      id: "s1",
      status: "ACTIVE",
      customerName: "Alice",
      startedAt: "2026-08-17T10:00:00.000Z",
      plannedEndAt: "2026-08-17T11:00:00.000Z",
      elapsedSeconds: 7200,
      hourlyRateSnapshot: 350,
      billEstimate: 700,
      assignedStaffName: "Ram",
      players: [
        { id: "p1", name: "Ajinkya", position: 1 },
        { id: "p2", name: "Rahul", position: 2 }
      ],
      playerTotals: [
        { playerId: "p1", name: "Ajinkya", lostFrames: 0, dueAmount: 0 },
        { playerId: "p2", name: "Rahul", lostFrames: 1, dueAmount: 360 }
      ],
      currentFrameNumber: 2,
      billSummary: {
        tableAmount: 700,
        categoryTotals: { FOOD: 60, CIGARETTES: 0, BEVERAGES: 0 },
        itemTotal: 60,
        grandTotal: 760
      },
      sessionSummary: {
        tableAmount: 1060,
        itemTotal: 60,
        grandTotal: 1120
      }
    });
    expect(card?.currentSession?.currentBill).toMatchObject({
      id: "b1",
      label: "Bill 1",
      frameNumber: 2,
      loserPlayerId: null,
      loserPlayerName: null,
      summary: { tableAmount: 700, itemTotal: 60, grandTotal: 760 },
      items: [
        { id: "bi1", name: "Chai", category: "FOOD", quantity: 2, unitPriceAmount: 30, lineTotalAmount: 60 }
      ]
    });
  });

  it("falls back to PS5 member rates when no pricing rules exist", async () => {
    mocks.prisma.clubTable.findMany.mockResolvedValue([
      {
        id: "p1",
        number: "PS5 1",
        gameType: "PS5",
        pricingGroup: "players-1",
        status: "AVAILABLE",
        sessions: []
      }
    ]);
    mocks.prisma.tablePricing.findMany.mockResolvedValue([]);

    const board = await getLiveTableBoard("biz-1");

    const card = board[0];
    expect(card?.currentSession).toBeNull();
    expect(card?.hourlyRate).toBe(100);
    expect(card?.ps5MemberRates).toEqual({ 1: 100, 2: 150, 3: 200, 4: 250 });
  });

  it("attaches the most recent closed bill and upcoming booking badge per table", async () => {
    mocks.prisma.clubTable.findMany.mockResolvedValue([
      {
        id: "t2",
        number: "Pool 1",
        gameType: "POOL",
        pricingGroup: "standard",
        status: "AVAILABLE",
        sessions: []
      }
    ]);
    mocks.prisma.session.findMany.mockResolvedValue([
      {
        id: "s1",
        tableId: "t2",
        actualEndAt: new Date("2026-08-17T11:30:00.000Z"),
        bills: [{
          label: null,
          openedAt: new Date("2026-08-17T11:00:00.000Z"),
          closedAt: new Date("2026-08-17T11:30:00.000Z"),
          tableAmountSnapshot: 350,
          itemTotalAmountSnapshot: 60,
          items: [{
            id: "cbi1",
            nameSnapshot: "Fries",
            category: "FOOD",
            quantity: 1,
            unitPriceAmount: 60,
            lineTotalAmount: 60
          }]
        }]
      }
    ]);
    mocks.prisma.booking.findMany.mockResolvedValue([
      {
        tableId: "t2",
        startsAt: new Date("2026-08-17T13:00:00.000Z"),
        endsAt: new Date("2026-08-17T14:00:00.000Z"),
        status: "CONFIRMED",
        customer: { name: "Bob" }
      }
    ]);

    const board = await getLiveTableBoard("biz-1");

    const card = board[0];
    expect(card?.recentBill).toMatchObject({
      id: "recent-t2",
      label: "Bill",
      openedAt: "2026-08-17T11:00:00.000Z",
      closedAt: "2026-08-17T11:30:00.000Z",
      summary: {
        tableAmount: 350,
        categoryTotals: { FOOD: 60, CIGARETTES: 0, BEVERAGES: 0 },
        discountAmount: 0,
        itemTotal: 60,
        grandTotal: 410
      },
      items: []
    });
    expect(card?.upcomingBooking).toEqual({
      startsAt: "2026-08-17T13:00:00.000Z",
      endsAt: "2026-08-17T14:00:00.000Z",
      status: "CONFIRMED",
      customerName: "Bob"
    });
  });

  it("shows the full last session total across all closed frames", async () => {
    mocks.prisma.clubTable.findMany.mockResolvedValue([
      {
        id: "t2",
        number: "Pool 1",
        gameType: "POOL",
        pricingGroup: "standard",
        status: "AVAILABLE",
        sessions: []
      }
    ]);
    mocks.prisma.session.findMany.mockResolvedValue([
      {
        id: "s2",
        tableId: "t2",
        startedAt: new Date("2026-08-17T10:00:00.000Z"),
        actualEndAt: new Date("2026-08-17T10:02:00.000Z"),
        bills: [
          {
            id: "frame-1",
            label: "Bill 1",
            openedAt: new Date("2026-08-17T10:00:00.000Z"),
            closedAt: new Date("2026-08-17T10:01:00.000Z"),
            frameNumber: 1,
            loserPlayerId: "p1",
            loserPlayer: { name: "Ajinkya" },
            tableAmountSnapshot: 4,
            itemTotalAmountSnapshot: 0,
            totalAmountSnapshot: 4,
            items: []
          },
          {
            id: "frame-2",
            label: "Bill 2",
            openedAt: new Date("2026-08-17T10:01:00.000Z"),
            closedAt: new Date("2026-08-17T10:02:00.000Z"),
            frameNumber: 2,
            loserPlayerId: "p2",
            loserPlayer: { name: "Ajay" },
            tableAmountSnapshot: 4,
            itemTotalAmountSnapshot: 0,
            totalAmountSnapshot: 4,
            items: []
          }
        ]
      }
    ]);

    const board = await getLiveTableBoard("biz-1");

    expect(board[0]?.recentBill).toMatchObject({
      id: "recent-t2",
      summary: { tableAmount: 8, itemTotal: 0, grandTotal: 8 },
      openedAt: "2026-08-17T10:00:00.000Z",
      closedAt: "2026-08-17T10:02:00.000Z"
    });
  });
});

describe("getOpenCounterBills", () => {
  beforeEach(() => {
    mocks.prisma.bill.findMany.mockReset();
  });

  it("maps open counter bills with item totals", async () => {
    mocks.prisma.bill.findMany.mockResolvedValue([
      {
        id: "cb1",
        label: "Billing Desk",
        openedAt: new Date("2026-08-17T10:00:00.000Z"),
        items: [
          {
            id: "i1",
            nameSnapshot: "Water",
            category: "BEVERAGES",
            quantity: 1,
            unitPriceAmount: 20,
            lineTotalAmount: 20
          },
          {
            id: "i2",
            nameSnapshot: "Fries",
            category: "FOOD",
            quantity: 1,
            unitPriceAmount: 110,
            lineTotalAmount: 110
          }
        ]
      }
    ]);

    const bills = await getOpenCounterBills("biz-1");

    expect(bills).toEqual([
      {
        id: "cb1",
        label: "Billing Desk",
        openedAt: "2026-08-17T10:00:00.000Z",
        closedAt: null,
        summary: {
          tableAmount: 0,
          categoryTotals: { FOOD: 110, CIGARETTES: 0, BEVERAGES: 20 },
          discountAmount: 0,
          itemSubtotal: 130,
          itemTotal: 130,
          grandTotal: 130
        },
        items: [
          { id: "i1", name: "Water", category: "BEVERAGES", quantity: 1, unitPriceAmount: 20, lineTotalAmount: 20 },
          { id: "i2", name: "Fries", category: "FOOD", quantity: 1, unitPriceAmount: 110, lineTotalAmount: 110 }
        ]
      }
    ]);
    expect(mocks.prisma.bill.findMany).toHaveBeenCalledWith({
      where: { businessId: "biz-1", kind: "COUNTER", status: "OPEN" },
      orderBy: { openedAt: "desc" },
      select: {
        id: true,
        label: true,
        openedAt: true,
        items: {
          orderBy: { createdAt: "asc" },
          select: { id: true, nameSnapshot: true, category: true, quantity: true, unitPriceAmount: true, lineTotalAmount: true }
        }
      }
    });
  });

  it("returns an empty list when no counter bills are open", async () => {
    mocks.prisma.bill.findMany.mockResolvedValue([]);

    const bills = await getOpenCounterBills("biz-1");

    expect(bills).toEqual([]);
  });
});

describe("getProductOptions", () => {
  beforeEach(() => {
    mocks.prisma.product.findMany.mockReset();
  });

  it("maps active products ordered by category then name", async () => {
    mocks.prisma.product.findMany.mockResolvedValue([
      { id: "p1", name: "Cold Coffee", category: "BEVERAGES", priceAmount: "120", trackInventory: true, stockOnHand: 8, stockUnit: "bottles", unitsPerPack: 1 },
      { id: "p3", name: "Hot Chocolate", category: "BEVERAGES", priceAmount: "140", trackInventory: true, stockOnHand: 8, stockUnit: "servings", unitsPerPack: 1 },
      { id: "p2", name: "Fries", category: "FOOD", priceAmount: 110, trackInventory: false, stockOnHand: 12, stockUnit: "portions", unitsPerPack: 1 }
    ]);

    const options = await getProductOptions("biz-1");

    expect(options).toEqual([
      { id: "p1", name: "Cold Coffee", category: "BEVERAGES", priceAmount: 120, trackInventory: true, stockOnHand: 8, stockUnit: "bottles", unitsPerPack: 1 },
      { id: "p3", name: "Hot Chocolate", category: "BEVERAGES", priceAmount: 140, trackInventory: false, stockOnHand: 8, stockUnit: "servings", unitsPerPack: 1 },
      { id: "p2", name: "Fries", category: "FOOD", priceAmount: 110, trackInventory: false, stockOnHand: 12, stockUnit: "portions", unitsPerPack: 1 }
    ]);
    expect(mocks.prisma.product.findMany).toHaveBeenCalledWith({
      where: { businessId: "biz-1", active: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        category: true,
        priceAmount: true,
        trackInventory: true,
        stockOnHand: true,
        stockUnit: true,
        unitsPerPack: true
      }
    });
  });

  it("returns an empty list when the business has no products", async () => {
    mocks.prisma.product.findMany.mockResolvedValue([]);

    const options = await getProductOptions("biz-1");

    expect(options).toEqual([]);
  });
});
