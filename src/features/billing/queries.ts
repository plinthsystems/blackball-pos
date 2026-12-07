import { prisma } from "@/server/db/prisma";
import type {
  BillingFilters,
  BillingPageData,
  BillingCreditAccount,
  BillingRecord,
  BillingFrameRecord,
  BillingStatus,
  BillingKind,
  ProductCategory
} from "./types";
import type { CurrentEmployeeContext, AccountType } from "@/server/auth/current-employee";
import { calculateBillSegmentTableAmount } from "@/server/domain/bill-summary";
import { addDaysToDateKey, storeDateStart, STORE_TIME_ZONE } from "@/lib/time";
import { getRecordedFoodMenuDiscount, isFoodMenuDiscountItem } from "@/server/domain/food-discount";
import { calculateBillableSeconds } from "@/server/domain/session-calculations";
import { getProductOptions } from "@/features/live-tables/queries";

export function buildBillingCreditAccounts(records: BillingRecord[]): BillingCreditAccount[] {
  const accounts = new Map<string, BillingCreditAccount>();

  function add(name: string | null | undefined, amount: number, billCount: number, lostFrames: number) {
    if (amount <= 0) return;
    const accountName = name?.trim() || "Unassigned";
    const existing = accounts.get(accountName) ?? { name: accountName, remainingAmount: 0, billCount: 0, lostFrames: 0 };
    accounts.set(accountName, {
      name: accountName,
      remainingAmount: roundMoney(existing.remainingAmount + amount),
      billCount: existing.billCount + billCount,
      lostFrames: existing.lostFrames + lostFrames
    });
  }

  for (const record of records) {
    const playerTotals = (record.playerTotals ?? []).filter((player) => player.remainingAmount > 0);
    if (playerTotals.length > 0) {
      for (const player of playerTotals) {
        add(player.name, player.remainingAmount, 1, player.lostFrames);
      }

      const assignedAmount = roundMoney(playerTotals.reduce((sum, player) => sum + player.remainingAmount, 0));
      const unassignedAmount = roundMoney(Math.max(0, (record.remainingAmount ?? 0) - assignedAmount));
      add(record.customerName, unassignedAmount, 1, 0);
      continue;
    }

    add(record.customerName, record.remainingAmount ?? 0, 1, 0);
  }

  return Array.from(accounts.values()).sort((a, b) => b.remainingAmount - a.remainingAmount || a.name.localeCompare(b.name));
}

export async function getBillingPageData(
  businessId: string,
  filters: BillingFilters,
  context: CurrentEmployeeContext,
  now = new Date()
): Promise<BillingPageData> {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 50;
  const skip = (page - 1) * pageSize;

  const whereClause = await buildWhereClause(businessId, filters, context.accountType, context.employeeId);

  const [bills, products] = await Promise.all([
    prisma.bill.findMany({
      where: whereClause,
      orderBy: { openedAt: "desc" },
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            nameSnapshot: true,
            category: true,
            quantity: true,
            unitPriceAmount: true,
            lineTotalAmount: true
          }
        },
        payments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, method: true, amount: true, createdAt: true }
        },
        loserPlayer: { select: { name: true } },
        session: {
          select: {
            table: { select: { number: true } },
            customer: { select: { name: true, phone: true } },
            assignedEmployee: { select: { name: true } },
            startedAt: true,
            actualEndAt: true,
            plannedEndAt: true,
            pausedAt: true,
            hourlyRateSnapshot: true,
            billableSecondsSnapshot: true,
            status: true,
            pauses: { select: { pausedAt: true, resumedAt: true } },
            players: { orderBy: { position: "asc" }, select: { id: true, name: true, position: true } },
            bills: {
              where: { status: "CLOSED" },
              select: {
                loserPlayerId: true,
                totalAmountSnapshot: true,
                paymentStatus: true,
                payments: { select: { id: true, method: true, amount: true, createdAt: true } },
                loserPlayer: { select: { name: true } }
              }
            }
          }
        }
      }
    }),
    getProductOptions(businessId)
  ]);

  const groupedRecords = combineSessionRecords(bills.map((bill) => mapBillToRecord(bill, now)), now);
  const records = groupedRecords.slice(skip, skip + pageSize);

  return {
    records,
    total: groupedRecords.length,
    creditAccounts: buildBillingCreditAccounts(groupedRecords),
    filters,
    staffOptions: [],
    tables: [],
    products
  };
}

async function buildWhereClause(
  businessId: string,
  filters: BillingFilters,
  accountType: AccountType,
  employeeId: string
): Promise<Record<string, unknown>> {
  const where: Record<string, unknown> = { businessId };

  if (filters.status && filters.status !== "ALL") {
    where.status = filters.status;
  }
  if (filters.kind && filters.kind !== "ALL") {
    if (filters.kind === "DUE") {
      where.paymentStatus = { in: ["UNPAID", "PARTIAL"] };
    } else {
      where.kind = filters.kind;
    }
  }
  if (filters.dateFrom || filters.dateTo) {
    where.openedAt = {
      ...(where.openedAt as Record<string, unknown> ?? {}),
      ...(filters.dateFrom ? { gte: storeDateStart(filters.dateFrom) } : {}),
      ...(filters.dateTo
        ? { lt: storeDateStart(addDaysToDateKey(filters.dateTo, 1)) }
        : {})
    };
  }
  if (filters.staffId || filters.tableId) {
    where.session = {
      is: {
        ...(filters.staffId ? { assignedEmployeeId: filters.staffId } : {}),
        ...(filters.tableId ? { tableId: filters.tableId } : {})
      }
    };
  }

  void accountType;
  void employeeId;

  // Category filter: find bills that have items in this category
  if (filters.category && filters.category !== "ALL") {
    where.items = {
      some: {
        category: filters.category
      }
    };
  }

  const search = filters.search?.trim();
  if (search) {
    const contains = { contains: search, mode: "insensitive" as const };
    const matchingCustomers = await prisma.customer.findMany({
      where: { businessId, name: contains },
      select: { id: true }
    });
    where.AND = [{
      OR: [
        { label: contains },
        { loserPlayer: { name: contains } },
        ...(matchingCustomers.length > 0
          ? [{ session: { is: { customerId: { in: matchingCustomers.map((customer) => customer.id) } } } }]
          : []),
        { session: { is: { table: { is: { number: contains } } } } },
        { items: { some: { nameSnapshot: contains } } }
      ]
    }];
  }

  return where;
}

function mapBillToRecord(bill: {
  id: string;
  sessionId: string | null;
  label: string | null;
  kind: BillingKind;
  status: BillingStatus;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  openedAt: Date;
  closedAt: Date | null;
  tableAmountSnapshot: unknown;
  itemTotalAmountSnapshot: unknown;
  totalAmountSnapshot: unknown;
  frameNumber?: number | null;
  loserPlayerId?: string | null;
  loserPlayer?: { name: string } | null;
  items: Array<{
    id: string;
    nameSnapshot: string;
    category: ProductCategory;
    quantity: number;
    unitPriceAmount: unknown;
    lineTotalAmount: unknown;
  }>;
  payments: Array<{ id: string; method: "CASH" | "CARD" | "UPI" | "SPLIT"; amount: unknown; createdAt: Date }>;
  session: {
    table: { number: string } | null;
    customer: { name: string | null; phone: string | null } | null;
    assignedEmployee: { name: string | null } | null;
    startedAt: Date;
    actualEndAt: Date | null;
    plannedEndAt: Date;
    pausedAt: Date | null;
    hourlyRateSnapshot: unknown;
    billableSecondsSnapshot: number;
    status: string;
    pauses: Array<{ pausedAt: Date; resumedAt: Date | null }>;
    players?: Array<{ id: string; name: string; position: number }>;
    bills?: Array<{
      loserPlayerId: string | null;
      totalAmountSnapshot: unknown;
      paymentStatus?: "UNPAID" | "PARTIAL" | "PAID";
      payments?: Array<{ id: string; method: "CASH" | "CARD" | "UPI" | "SPLIT"; amount: unknown; createdAt: Date }>;
      loserPlayer: { name: string } | null;
    }>;
  } | null;
}, now: Date): BillingRecord {
  const tableNumber = bill.session?.table?.number ?? null;
  const staffName = bill.session?.assignedEmployee?.name ?? null;
  const customerName = bill.session?.customer?.name ?? null;
  const customerPhone = bill.session?.customer?.phone ?? null;
  const billStartedAt = bill.session && bill.label === "Bill 1" ? bill.session.startedAt : bill.openedAt;
  const pauses = [...(bill.session?.pauses ?? [])];
  if (bill.session?.status === "PAUSED" && bill.session.pausedAt && !pauses.some((pause) => !pause.resumedAt)) {
    pauses.push({ pausedAt: bill.session.pausedAt, resumedAt: null });
  }

  const categoryMap = new Map<string, { total: number }>();
  const addItemCategory = (category: ProductCategory, amount: number) => {
    const existing = categoryMap.get(category) ?? { total: 0 };
    categoryMap.set(category, { total: existing.total + amount });
  };

  for (const item of bill.items) {
    addItemCategory(item.category, Number(item.lineTotalAmount));
  }

  const categorySummaries = Array.from(categoryMap.entries()).map(([category, data]) => ({
    category: category as ProductCategory,
    total: data.total
  }));

  const itemTotalFromLines = roundMoney(bill.items.reduce((sum, item) => sum + Number(item.lineTotalAmount), 0));
  const tableHourlyRate = bill.session ? Number(bill.session.hourlyRateSnapshot) : 0;
  const tableEnd = bill.status === "OPEN" ? now : bill.closedAt;
  const tableDurationSeconds = bill.session && tableEnd
    ? calculateBillableSeconds({ startedAt: billStartedAt, endedAt: tableEnd, pauses })
    : 0;
  const tableDurationMinutes = Math.ceil(tableDurationSeconds / 60);
  const calculatedOpenTableAmount = bill.kind === "SESSION" && bill.session && bill.status === "OPEN"
    ? calculateBillSegmentTableAmount({ startedAt: billStartedAt, endedAt: now, hourlyRate: tableHourlyRate, pauses })
    : 0;
  const tableAmount = bill.status === "OPEN"
    ? calculatedOpenTableAmount
    : Number(bill.tableAmountSnapshot);
  const itemTotal = bill.status === "OPEN" ? itemTotalFromLines : Number(bill.itemTotalAmountSnapshot);
  const totalAmount = bill.status === "OPEN" ? roundMoney(tableAmount + itemTotal) : Number(bill.totalAmountSnapshot);
  const discountAmount = getRecordedFoodMenuDiscount(bill.items);
  const itemSubtotal = roundMoney(itemTotal + discountAmount);
  const payments = bill.payments.map((payment) => ({
    id: payment.id,
    method: payment.method === "CASH" ? "CASH" as const : "UPI" as const,
    amount: Number(payment.amount),
    createdAt: payment.createdAt.toISOString()
  }));
  const recordedPaidAmount = roundMoney(payments.reduce((sum, payment) => sum + payment.amount, 0));
  const paidAmount = bill.paymentStatus === "PAID" && payments.length === 0 ? totalAmount : recordedPaidAmount;
  const playerTotals = bill.session?.players?.map((player) => {
    const lostBills = (bill.session?.bills ?? []).filter((frameBill) => frameBill.loserPlayerId === player.id);
    const dueAmount = roundMoney(lostBills.reduce((sum, frameBill) => sum + Number(frameBill.totalAmountSnapshot), 0));
    const paidAmount = roundMoney(lostBills.reduce((sum, frameBill) => {
      const payments = frameBill.payments ?? [];
      if (frameBill.paymentStatus === "PAID" && payments.length === 0) return sum + Number(frameBill.totalAmountSnapshot);
      return sum + payments.reduce((paid, payment) => paid + Number(payment.amount), 0);
    }, 0));
    const remainingAmount = roundMoney(Math.max(0, dueAmount - paidAmount));
    return {
      playerId: player.id,
      name: player.name,
      lostFrames: lostBills.length,
      dueAmount,
      paidAmount,
      remainingAmount,
      paymentStatus: (remainingAmount <= 0 ? "PAID" : paidAmount > 0 ? "PARTIAL" : "UNPAID") as "PAID" | "PARTIAL" | "UNPAID",
      payments: lostBills.flatMap((frameBill) => (frameBill.payments ?? []).map((payment) => ({
        id: payment.id,
        method: payment.method === "CASH" ? "CASH" as const : "UPI" as const,
        amount: Number(payment.amount),
        createdAt: payment.createdAt.toISOString()
      })))
    };
  });

  return {
    id: bill.id,
    sessionId: bill.sessionId,
    label: bill.label ?? "Bill",
    kind: bill.kind,
    status: bill.status,
    paymentStatus: bill.paymentStatus,
    tableNumber,
    sessionLabel: bill.session ? formatSessionLabel(billStartedAt, bill.closedAt ?? bill.session.actualEndAt ?? bill.session.plannedEndAt) : null,
    openedAt: billStartedAt.toISOString(),
    closedAt: bill.closedAt?.toISOString() ?? null,
    totalAmount,
    tableAmount,
    tableDurationMinutes,
    tableDurationSeconds,
    tableHourlyRate,
    itemTotal,
    itemSubtotal,
    discountAmount,
    paidAmount,
    remainingAmount: roundMoney(Math.max(0, totalAmount - paidAmount)),
    payments,
    items: bill.items.filter((item) => !isFoodMenuDiscountItem({ name: item.nameSnapshot })).map((item) => ({
      id: item.id,
      name: item.nameSnapshot,
      category: item.category,
      quantity: item.quantity,
      unitPrice: Number(item.unitPriceAmount),
      lineTotal: Number(item.lineTotalAmount)
    })),
    categorySummaries,
    assignedStaffName: staffName,
    customerName,
    customerPhone,
    frameNumber: bill.frameNumber ?? null,
    loserPlayerId: bill.loserPlayerId ?? null,
    loserPlayerName: bill.loserPlayer?.name ?? null,
    players: bill.session?.players,
    playerTotals,
    frames: bill.kind === "SESSION" ? [{
      id: bill.id,
      frameNumber: bill.frameNumber ?? null,
      openedAt: billStartedAt.toISOString(),
      closedAt: bill.closedAt?.toISOString() ?? null,
      tableDurationSeconds,
      tableAmount,
      itemTotal,
      totalAmount,
      paymentStatus: bill.paymentStatus,
      paidAmount,
      remainingAmount: roundMoney(Math.max(0, totalAmount - paidAmount)),
      loserPlayerId: bill.loserPlayerId ?? null,
      loserPlayerName: bill.loserPlayer?.name ?? null,
      payments
    }] : []
  };
}

function combineSessionRecords(records: BillingRecord[], now: Date): BillingRecord[] {
  const sessionGroups = new Map<string, BillingRecord[]>();
  const combined: BillingRecord[] = [];

  for (const record of records) {
    if (!record.sessionId) {
      combined.push(record);
      continue;
    }
    const group = sessionGroups.get(record.sessionId) ?? [];
    group.push(record);
    sessionGroups.set(record.sessionId, group);
  }

  for (const group of sessionGroups.values()) {
    const ordered = [...group].sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    const primary = ordered[ordered.length - 1] ?? group[0];
    const frames = ordered.flatMap((record) => record.frames ?? []);
    const tableAmount = roundMoney(ordered.reduce((sum, record) => sum + record.tableAmount, 0));
    const itemTotal = roundMoney(ordered.reduce((sum, record) => sum + record.itemTotal, 0));
    const itemSubtotal = roundMoney(ordered.reduce((sum, record) => sum + (record.itemSubtotal ?? record.itemTotal), 0));
    const discountAmount = roundMoney(ordered.reduce((sum, record) => sum + (record.discountAmount ?? 0), 0));
    const paidAmount = roundMoney(ordered.reduce((sum, record) => sum + (record.paidAmount ?? 0), 0));
    const totalAmount = roundMoney(ordered.reduce((sum, record) => sum + record.totalAmount, 0));
    const categoryMap = new Map<ProductCategory, number>();
    for (const record of ordered) {
      for (const category of record.categorySummaries) {
        categoryMap.set(category.category, roundMoney((categoryMap.get(category.category) ?? 0) + category.total));
      }
    }
    const categorySummaries = Array.from(categoryMap, ([category, total]) => ({ category, total }));
    const closedAt = ordered.every((record) => record.closedAt)
      ? ordered.reduce<string | null>((latest, record) => !latest || (record.closedAt && record.closedAt > latest) ? record.closedAt : latest, null)
      : null;
    const status = ordered.some((record) => record.status === "OPEN") ? "OPEN" : ordered.some((record) => record.status === "CANCELLED") ? "CANCELLED" : "CLOSED";
    const paymentStatus = status === "OPEN"
      ? "UNPAID"
      : ordered.every((record) => record.paymentStatus === "PAID")
        ? "PAID"
        : ordered.some((record) => record.paymentStatus === "PAID" || record.paymentStatus === "PARTIAL")
          ? "PARTIAL"
          : "UNPAID";
    const playerTotals = primary.playerTotals;

    combined.push({
      ...primary,
      id: primary.id,
      status,
      paymentStatus,
      openedAt: ordered[0]?.openedAt ?? primary.openedAt,
      closedAt,
      totalAmount,
      tableAmount,
      tableDurationMinutes: Math.ceil(ordered.reduce((sum, record) => sum + (record.tableDurationSeconds ?? record.tableDurationMinutes * 60), 0) / 60),
      tableDurationSeconds: ordered.reduce((sum, record) => sum + (record.tableDurationSeconds ?? record.tableDurationMinutes * 60), 0),
      itemTotal,
      itemSubtotal,
      discountAmount,
      paidAmount,
      remainingAmount: roundMoney(Math.max(0, totalAmount - paidAmount)),
      payments: ordered.flatMap((record) => record.payments ?? []),
      items: ordered.flatMap((record) => record.items),
      categorySummaries,
      frameNumber: null,
      loserPlayerId: null,
      loserPlayerName: null,
      playerTotals,
      frames,
      sessionLabel: formatSessionLabel(new Date(ordered[0]?.openedAt ?? primary.openedAt), new Date(closedAt ?? now))
    });
  }

  return combined.sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

function roundMoney(amount: number) {
  return Math.round(amount * 100) / 100;
}

function formatSessionLabel(startedAt: Date, endedAt: Date): string {
  const start = new Intl.DateTimeFormat("en-IN", {
    timeZone: STORE_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(startedAt);

  const end = new Intl.DateTimeFormat("en-IN", {
    timeZone: STORE_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(endedAt);

  return `${start} → ${end} IST`;
}
