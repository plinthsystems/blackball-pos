import { prisma } from "@/server/db/prisma";
import { isPreparedBeverageName } from "@/features/inventory/prepared-beverages";
import { calculateBillSegmentTableAmount, combineBillSummaries, summarizeBill } from "@/server/domain/bill-summary";
import { calculateBillableSeconds, calculateMinuteBasedTableCharge } from "@/server/domain/session-calculations";
import { getUpcomingBookingBadges } from "@/features/booking/queries";
import type { BillLineItem, CounterBillData, LiveBillData, LiveTableCardData, ProductOption } from "./types";

export async function getLiveTableBoard(businessId: string): Promise<LiveTableCardData[]> {
  const [tables, pricingRules, bookingBadges, recentSessions] = await Promise.all([
    prisma.clubTable.findMany({
      where: { businessId, active: true },
      orderBy: [{ gameType: "asc" }, { number: "asc" }],
      select: {
        id: true,
        number: true,
        gameType: true,
        status: true,
        pricingGroup: true,
        sessions: {
          where: { status: { in: ["ACTIVE", "PAUSED"] } },
          orderBy: { startedAt: "desc" },
          take: 1,
          select: {
            id: true,
            status: true,
            startedAt: true,
            plannedEndAt: true,
            pausedAt: true,
            ps5MemberCount: true,
            hourlyRateSnapshot: true,
            billableSecondsSnapshot: true,
            customer: { select: { name: true } },
            assignedEmployee: { select: { name: true } },
            players: {
              orderBy: { position: "asc" },
              select: { id: true, name: true, position: true }
            },
            pauses: { select: { pausedAt: true, resumedAt: true } },
            bills: {
              where: { status: { in: ["OPEN", "CLOSED"] } },
              orderBy: { openedAt: "desc" },
              select: {
                id: true,
                label: true,
                openedAt: true,
                closedAt: true,
                status: true,
                frameNumber: true,
                loserPlayerId: true,
                loserPlayer: { select: { name: true } },
                totalAmountSnapshot: true,
                tableAmountSnapshot: true,
                itemTotalAmountSnapshot: true,
                items: {
                  orderBy: { createdAt: "asc" },
                  select: { id: true, nameSnapshot: true, category: true, quantity: true, unitPriceAmount: true, lineTotalAmount: true }
                }
              }
            }
          }
        }
      }
    }),
    prisma.tablePricing.findMany({ where: { businessId, durationMinutes: 60 } }),
    getUpcomingBookingBadges(businessId),
    prisma.session.findMany({
      where: { businessId, status: "COMPLETED" },
      orderBy: { actualEndAt: "desc" },
      take: 25,
      select: {
        id: true,
        tableId: true,
        actualEndAt: true,
        bills: {
          where: { status: "CLOSED", kind: "SESSION" },
          orderBy: { openedAt: "asc" },
          select: {
            label: true,
            openedAt: true,
            closedAt: true,
            tableAmountSnapshot: true,
            itemTotalAmountSnapshot: true,
            items: {
              orderBy: { createdAt: "asc" },
              select: { id: true, nameSnapshot: true, category: true, quantity: true, unitPriceAmount: true, lineTotalAmount: true }
            }
          }
        }
      }
    })
  ]);
  const recentBillByTableId = new Map<string, LiveBillData>();
  for (const session of recentSessions) {
    if (recentBillByTableId.has(session.tableId) || session.bills.length === 0) continue;
    const firstBill = session.bills[0];
    const lastBill = session.bills[session.bills.length - 1];
    const summary = combineBillSummaries(session.bills.map((bill) => ({
      ...summarizeBill({
        tableAmount: Number(bill.tableAmountSnapshot),
        items: bill.items.map((item) => ({ category: item.category, lineTotalAmount: Number(item.lineTotalAmount) }))
      }),
      tableDurationSeconds: 0
    })));
    recentBillByTableId.set(session.tableId, {
      id: `recent-${session.tableId}`,
      label: lastBill.label ?? "Bill",
      openedAt: firstBill.openedAt.toISOString(),
      closedAt: lastBill.closedAt?.toISOString() ?? session.actualEndAt?.toISOString() ?? null,
      frameNumber: null,
      loserPlayerId: null,
      loserPlayerName: null,
      summary,
      items: []
    });
  }

  const hourlyRateByTableType = new Map(
    pricingRules.map((rule) => [`${rule.gameType}:${rule.pricingGroup}`, Number(rule.priceAmount)])
  );
  const ps5MemberRates = {
    1: hourlyRateByTableType.get("PS5:players-1") ?? 100,
    2: hourlyRateByTableType.get("PS5:players-2") ?? 150,
    3: hourlyRateByTableType.get("PS5:players-3") ?? 200,
    4: hourlyRateByTableType.get("PS5:players-4") ?? 250
  } satisfies Record<1 | 2 | 3 | 4, number>;
  const now = new Date();

  return tables.map((table) => {
    const session = table.sessions[0];
    const pauses = [...(session?.pauses ?? [])];
    if (session?.status === "PAUSED" && session.pausedAt && !pauses.some((pause) => !pause.resumedAt)) {
      pauses.push({ pausedAt: session.pausedAt, resumedAt: null });
    }
    const elapsedSeconds = session ? calculateBillableSeconds({ startedAt: session.startedAt, endedAt: now, pauses }) : 0;
    const baseHourlyRate = table.gameType === "PS5" ? ps5MemberRates[1] : hourlyRateByTableType.get(`${table.gameType}:${table.pricingGroup}`) ?? 0;
    const hourlyRate = session ? Number(session.hourlyRateSnapshot) || baseHourlyRate : baseHourlyRate;
    const currentCharge = calculateMinuteBasedTableCharge({ billableSeconds: elapsedSeconds, hourlyRate });
    const openBill = session?.bills.find((bill) => bill.status === "OPEN");
    const currentBill = openBill
      ? mapOpenBill(openBill, currentBillTableAmount(
          openBill.label === "Bill 1" ? session.startedAt : openBill.openedAt,
          now,
          hourlyRate,
          pauses
        ))
      : null;
    const sessionSummary = combineBillSummaries((session?.bills ?? []).map((frameBill) => {
      const frameStartedAt = frameBill.label === "Bill 1" && session ? session.startedAt : frameBill.openedAt;
      const frameEndedAt = frameBill.status === "OPEN" ? now : frameBill.closedAt ?? now;
      const frameTableAmount = frameBill.status === "OPEN"
        ? currentBill?.summary.tableAmount ?? 0
        : Number(frameBill.tableAmountSnapshot ?? 0);
      const frameSummary = summarizeBill({
        tableAmount: frameTableAmount,
        items: frameBill.items.map((item) => ({ category: item.category, lineTotalAmount: Number(item.lineTotalAmount) }))
      });
      return {
        ...frameSummary,
        tableDurationSeconds: calculateBillableSeconds({ startedAt: frameStartedAt, endedAt: frameEndedAt, pauses })
      };
    }));
    const players = session?.players ?? [];
    const playerTotals = session
      ? players.map((player) => {
          const lostBills = session.bills.filter((bill) => bill.status === "CLOSED" && bill.loserPlayerId === player.id);
          return {
            playerId: player.id,
            name: player.name,
            lostFrames: lostBills.length,
            dueAmount: roundMoney(lostBills.reduce((sum, bill) => sum + Number(bill.totalAmountSnapshot), 0))
          };
        })
      : [];
    const billSummary = currentBill?.summary ?? summarizeBill({ tableAmount: currentCharge, items: [] });
    return {
      id: table.id,
      number: table.number,
      gameType: table.gameType,
      status: table.status,
      hourlyRate,
      ps5MemberRates: table.gameType === "PS5" ? ps5MemberRates : undefined,
      currentSession: session
        ? {
            id: session.id,
            status: session.status,
            customerName: session.customer?.name ?? null,
            startedAt: session.startedAt.toISOString(),
            plannedEndAt: session.plannedEndAt.toISOString(),
            elapsedSeconds,
            ps5MemberCount: session.ps5MemberCount,
            hourlyRateSnapshot: hourlyRate,
            billEstimate: Number(session.billableSecondsSnapshot) || currentCharge,
            billSummary,
            sessionSummary,
            currentBill,
            players,
            playerTotals,
            currentFrameNumber: currentBill?.frameNumber ?? null,
            assignedStaffName: session.assignedEmployee?.name ?? null
          }
        : null,
      recentBill: recentBillByTableId.get(table.id) ?? null,
      upcomingBooking: bookingBadges.get(table.id) ?? null
    };
  });
}

export async function getOpenCounterBills(businessId: string): Promise<CounterBillData[]> {
  const bills = await prisma.bill.findMany({
    where: { businessId, kind: "COUNTER", status: "OPEN" },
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
  return bills.map((bill) => mapOpenBill(bill, 0));
}

export async function getProductOptions(businessId: string): Promise<ProductOption[]> {
  const products = await prisma.product.findMany({
    where: { businessId, active: true },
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

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    category: product.category,
    priceAmount: Number(product.priceAmount),
    trackInventory: (product.trackInventory || product.category === "CIGARETTES" || product.category === "BEVERAGES") && !isPreparedBeverageName(product.name),
    stockOnHand: product.stockOnHand,
    stockUnit: product.stockUnit,
    unitsPerPack: product.unitsPerPack
  }));
}

function mapOpenBill(
  bill: {
    id: string;
    label: string | null;
    openedAt: Date;
    closedAt?: Date | null;
    frameNumber?: number | null;
    loserPlayerId?: string | null;
    loserPlayer?: { name: string } | null;
    items: Array<{ id: string; nameSnapshot: string; category: "FOOD" | "CAFE" | "CIGARETTES" | "BEVERAGES"; quantity: number; unitPriceAmount: unknown; lineTotalAmount: unknown }>;
  },
  tableAmount: number
): LiveBillData {
  const items = mapBillItems(bill.items);
  return {
    id: bill.id,
    label: bill.label ?? "Bill",
    openedAt: bill.openedAt.toISOString(),
    closedAt: bill.closedAt?.toISOString() ?? null,
    ...(bill.frameNumber !== undefined ? { frameNumber: bill.frameNumber } : {}),
    ...(bill.loserPlayerId !== undefined ? { loserPlayerId: bill.loserPlayerId } : {}),
    ...(bill.loserPlayer !== undefined ? { loserPlayerName: bill.loserPlayer?.name ?? null } : {}),
    summary: summarizeBill({ tableAmount, items: items.map((item) => ({ category: item.category, lineTotalAmount: item.lineTotalAmount })) }),
    items
  };
}

function roundMoney(amount: number) {
  return Math.round(amount * 100) / 100;
}

function mapBillItems(
  items: Array<{ id: string; nameSnapshot: string; category: "FOOD" | "CAFE" | "CIGARETTES" | "BEVERAGES"; quantity: number; unitPriceAmount: unknown; lineTotalAmount: unknown }>
): BillLineItem[] {
  return items.map((item) => ({
    id: item.id,
    name: item.nameSnapshot,
    category: item.category,
    quantity: item.quantity,
    unitPriceAmount: Number(item.unitPriceAmount),
    lineTotalAmount: Number(item.lineTotalAmount)
  }));
}

function currentBillTableAmount(openedAt: Date, now: Date, hourlyRate: number, pauses: Array<{ pausedAt: Date; resumedAt: Date | null }>) {
  return calculateBillSegmentTableAmount({ startedAt: openedAt, endedAt: now, hourlyRate, pauses });
}
