"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/server/db/prisma";
import { getCurrentEmployeeContext } from "@/server/auth/current-employee";
import { isPreparedBeverageName } from "@/features/inventory/prepared-beverages";
import { requirePermission } from "@/server/auth/permissions";
import { calculateBillSegmentTableAmount } from "@/server/domain/bill-summary";
import { calculateFoodMenuDiscount, foodMenuDiscountBillItem } from "@/server/domain/food-discount";
import { DomainError } from "@/server/domain/errors";
import { noopDomainEventPublisher } from "@/server/domain/events";
import { prismaAuditLogRepository } from "@/server/repositories/audit-log-repository";
import { prismaSessionRepository } from "@/server/repositories/session-repository";
import { prismaTableRepository } from "@/server/repositories/table-repository";
import { SessionService } from "@/server/services/session-service";
import { TableService } from "@/server/services/table-service";
import {
  addBillItemSchema,
  closeCounterBillSchema,
  closeBillAndContinueSessionSchema,
  closeFrameSchema,
  recordBillPaymentSchema,
  endSessionSchema,
  extendSessionSchema,
  removeBillItemSchema,
  recordSessionPlayerPaymentSchema,
  sessionControlSchema,
  updateBillItemQuantitySchema,
  startCounterBillSchema,
  startWalkInSessionSchema,
  tableStatusSchema
} from "@/features/sessions/schemas";

type ActionResult = { ok: true; message: string } | { ok: false; message: string };

function services() {
  const transaction = <T,>(callback: (tx: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction((tx) => callback(tx));
  return {
    sessions: new SessionService(
      prismaTableRepository,
      prismaSessionRepository,
      prismaAuditLogRepository,
      noopDomainEventPublisher,
      transaction
    ),
    tables: new TableService(prismaTableRepository, prismaAuditLogRepository, noopDomainEventPublisher, transaction)
  };
}

function actionError(error: unknown): ActionResult {
  if (error instanceof DomainError) {
    return { ok: false, message: error.message };
  }
  return { ok: false, message: "The operation could not be completed. Please try again." };
}

export async function startWalkInSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "sessions.start");
    const parsed = startWalkInSessionSchema.parse(input);
    const [table, existingCustomer] = await Promise.all([
      prisma.clubTable.findFirst({
        where: { id: parsed.tableId, businessId: context.businessId },
        select: { gameType: true, pricingGroup: true }
      }),
      parsed.customerPhone
        ? prisma.customer.findFirst({
            where: { businessId: context.businessId, phone: parsed.customerPhone },
            select: { id: true, name: true }
          })
        : Promise.resolve(null)
    ]);
    if (!table) {
      throw new DomainError("TABLE_NOT_AVAILABLE", "This table is not available for a new session.");
    }
    if (table.gameType !== "PS5" && (!parsed.playerOneName || !parsed.playerTwoName)) {
      throw new DomainError("PLAYERS_REQUIRED", "Enter both player names before starting this match.");
    }
    const ps5MemberCount = table.gameType === "PS5" ? parsed.ps5MemberCount ?? 1 : null;
    const players = table.gameType === "PS5"
      ? undefined
      : parsed.playerOneName && parsed.playerTwoName
        ? [
            { name: parsed.playerOneName, position: 1 as const },
            { name: parsed.playerTwoName, position: 2 as const }
          ]
        : undefined;
    const pricingGroup = table.gameType === "PS5" ? ps5PricingGroup(ps5MemberCount ?? 1) : table.pricingGroup;
    const pricing = await prisma.tablePricing.findUnique({
      where: {
        businessId_gameType_pricingGroup_durationMinutes: {
          businessId: context.businessId,
          gameType: table.gameType,
          pricingGroup,
          durationMinutes: 60
        }
      },
      select: { priceAmount: true }
    });
    if (!pricing) {
      throw new DomainError("PRICING_NOT_FOUND", "Hourly rate was not found for this station.");
    }

    let customerId: string | null = null;
    if (parsed.customerName || parsed.customerPhone) {
      if (existingCustomer) {
        customerId = existingCustomer.id;
        if (parsed.customerName && parsed.customerName !== existingCustomer.name) {
          await prisma.customer.update({
            where: { id: existingCustomer.id, businessId: context.businessId },
            data: { name: parsed.customerName }
          });
        }
      } else {
        const customer = await prisma.customer.create({
          data: {
            businessId: context.businessId,
            name: parsed.customerName || "Walk-in customer",
            phone: parsed.customerPhone || null
          },
          select: { id: true }
        });
        customerId = customer.id;
      }
    }

    const sessionStartedAt = new Date();
    const session = await services().sessions.startWalkInSession({
      businessId: context.businessId,
      employeeId: context.employeeId,
      tableId: parsed.tableId,
      durationMinutes: parsed.durationMinutes,
      ps5MemberCount,
      hourlyRateSnapshot: Number(pricing.priceAmount),
      customerId,
      assignedEmployeeId: parsed.assignedEmployeeId ?? context.employeeId,
      ...(players ? { players } : {}),
      now: sessionStartedAt
    });

    await prisma.bill.create({
      data: {
        businessId: context.businessId,
        sessionId: session.sessionId,
        kind: "SESSION",
        status: "OPEN",
        label: "Bill 1",
        openedAt: sessionStartedAt,
        ...(players ? { frameNumber: 1 } : {})
      }
    });

    if (parsed.customerPhone) {
      void shareBookingLinkWithCustomer(context.businessId, parsed.customerPhone);
    }

    revalidatePath("/live-tables");
    return { ok: true, message: "Session started." };
  } catch (error) {
    return actionError(error);
  }
}

async function shareBookingLinkWithCustomer(businessId: string, phone: string) {
  try {
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: { slug: true, name: true }
    });
    if (!business) {
      return;
    }
    const { getBookingPageUrl, getBookingQrPngUrl } = await import("@/server/integrations/base-url");
    const { sendManualBookingShareMessage } = await import("@/server/integrations/whatsapp");
    await sendManualBookingShareMessage(phone, business.name, {
      bookingLink: getBookingPageUrl(business.slug),
      qrImageUrl: getBookingQrPngUrl(business.slug)
    });
  } catch {
    // WhatsApp share is best-effort; never breaks the POS flow.
  }
}

export async function extendSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "sessions.extend");
    const parsed = extendSessionSchema.parse(input);
    await services().sessions.extendSession({ ...parsed, businessId: context.businessId, employeeId: context.employeeId, now: new Date() });
    revalidatePath("/live-tables");
    return { ok: true, message: "Session extended." };
  } catch (error) {
    return actionError(error);
  }
}

export async function pauseSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "sessions.pause");
    const parsed = sessionControlSchema.parse(input);
    await services().sessions.pauseSession({
      businessId: context.businessId,
      employeeId: context.employeeId,
      sessionId: parsed.sessionId,
      now: new Date()
    });
    revalidatePath("/live-tables");
    return { ok: true, message: "Session paused. Table time and charges are stopped." };
  } catch (error) {
    return actionError(error);
  }
}

export async function resumeSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "sessions.resume");
    const parsed = sessionControlSchema.parse(input);
    await services().sessions.resumeSession({
      businessId: context.businessId,
      employeeId: context.employeeId,
      sessionId: parsed.sessionId,
      now: new Date()
    });
    revalidatePath("/live-tables");
    return { ok: true, message: "Session resumed." };
  } catch (error) {
    return actionError(error);
  }
}

export async function endSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "sessions.end");
    const parsed = endSessionSchema.parse(input);
    const now = new Date();
    const finalTotal = await prisma.$transaction(async (tx) => {
      const session = await tx.session.findFirst({
        where: { id: parsed.sessionId, businessId: context.businessId, status: { in: ["ACTIVE", "PAUSED"] } },
        include: { table: true }
      });
      if (!session) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Only an active or paused session can be ended.");
      }

      const openBill = await tx.bill.findFirst({
        where: { businessId: context.businessId, sessionId: session.id, status: "OPEN" },
        orderBy: { openedAt: "desc" },
        include: { items: true }
      });

      const closedTotal = openBill
        ? await closeBill(tx, context.businessId, openBill, Number(session.hourlyRateSnapshot), now, session.startedAt, parsed.applyFoodDiscount)
        : 0;
      return closedTotal;
    });

    await services().sessions.endSession({ ...parsed, businessId: context.businessId, employeeId: context.employeeId, now });
    revalidatePath("/live-tables");
    return { ok: true, message: `Session ended. Final total ${formatActionMoney(finalTotal)}.` };
  } catch (error) {
    return actionError(error);
  }
}

export async function addBillItemAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = addBillItemSchema.parse(input);

    await prisma.$transaction(async (tx) => {
      const [bill, product] = await Promise.all([
        tx.bill.findFirst({
          where: {
            id: parsed.billId,
            businessId: context.businessId,
            status: { in: ["OPEN", "CLOSED"] }
          },
          select: { id: true, status: true, paymentStatus: true, tableAmountSnapshot: true }
        }),
        tx.product.findFirst({
          where: {
            id: parsed.productId,
            businessId: context.businessId,
            active: true
          },
          select: { id: true, name: true, category: true, priceAmount: true, trackInventory: true }
        })
      ]);

      if (!bill || !product) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Open bill or product was not found.");
      }
      if (bill.status === "CLOSED" && bill.paymentStatus === "PAID") {
        throw new DomainError("BILL_NOT_DUE", "Paid bills cannot be edited.");
      }

      const unitPrice = Number(product.priceAmount);
      const lineTotal = Math.round(unitPrice * parsed.quantity * 100) / 100;
      const trackInventory = (product.trackInventory || product.category === "CIGARETTES" || product.category === "BEVERAGES") && !isPreparedBeverageName(product.name);
      if (trackInventory) {
        const stockUpdate = await tx.product.updateMany({
          where: { id: product.id, businessId: context.businessId, active: true, stockOnHand: { gte: parsed.quantity } },
          data: { stockOnHand: { decrement: parsed.quantity } }
        });
        if (stockUpdate.count !== 1) {
          throw new DomainError("INSUFFICIENT_STOCK", "Not enough stock available.");
        }
      }

      await tx.billItem.create({
        data: {
          businessId: context.businessId,
          billId: bill.id,
          productId: product.id,
          category: product.category,
          nameSnapshot: product.name,
          unitPriceAmount: product.priceAmount,
          quantity: parsed.quantity,
          lineTotalAmount: lineTotal
        }
      });
      if (bill.status === "CLOSED") {
        await recalculateClosedBillSnapshots(tx, bill.id, Number(bill.tableAmountSnapshot));
      }
    });

    revalidatePath("/live-tables");
    revalidatePath("/billing");
    return { ok: true, message: "Item added to bill." };
  } catch (error) {
    return actionError(error);
  }
}

export async function addSessionItemAction(input: unknown): Promise<ActionResult> {
  const value = input as { sessionId?: string; productId?: string; quantity?: number };
  if (!value.sessionId) {
    return addBillItemAction(input);
  }

  const context = await getCurrentEmployeeContext();
  const bill = await prisma.bill.findFirst({
    where: { businessId: context.businessId, sessionId: value.sessionId, status: "OPEN" },
    orderBy: { openedAt: "desc" },
    select: { id: true }
  });
  if (!bill) {
    return { ok: false, message: "Open bill was not found." };
  }
  return addBillItemAction({ billId: bill.id, productId: value.productId, quantity: value.quantity });
}

export async function removeBillItemAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = removeBillItemSchema.parse(input);
    await prisma.$transaction(async (tx) => {
      const item = await tx.billItem.findFirst({
        where: { id: parsed.billItemId, businessId: context.businessId, bill: { status: { in: ["OPEN", "CLOSED"] } } },
        select: { id: true, productId: true, quantity: true, bill: { select: { id: true, kind: true, status: true, paymentStatus: true, tableAmountSnapshot: true } } }
      });
      if (!item) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Open bill item was not found.");
      }
      if (item.bill?.status === "CLOSED" && item.bill.paymentStatus === "PAID") {
        throw new DomainError("BILL_NOT_DUE", "Paid bills cannot be edited.");
      }

      if (item.productId) {
        const product = await tx.product.findFirst({
          where: { id: item.productId, businessId: context.businessId },
          select: { name: true, trackInventory: true, category: true }
        });
        if (product && (product.trackInventory || product.category === "CIGARETTES" || product.category === "BEVERAGES") && !isPreparedBeverageName(product.name)) {
          await tx.product.updateMany({
            where: { id: item.productId, businessId: context.businessId },
            data: { stockOnHand: { increment: item.quantity } }
          });
        }
      }
      await tx.billItem.delete({ where: { id: item.id } });
      if (item.bill?.status === "CLOSED") {
        await recalculateClosedBillSnapshots(tx, item.bill.id, Number(item.bill.tableAmountSnapshot));
      }
    });
    revalidatePath("/live-tables");
    revalidatePath("/settings");
    revalidatePath("/billing");
    return { ok: true, message: "Item removed from bill." };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateBillItemQuantityAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = updateBillItemQuantitySchema.parse(input);

    await prisma.$transaction(async (tx) => {
      const item = await tx.billItem.findFirst({
        where: { id: parsed.billItemId, businessId: context.businessId, bill: { status: { in: ["OPEN", "CLOSED"] } } },
        select: { id: true, productId: true, quantity: true, unitPriceAmount: true, bill: { select: { id: true, status: true, paymentStatus: true, tableAmountSnapshot: true } } }
      });
      if (!item) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Bill item was not found.");
      }
      if (item.bill?.status === "CLOSED" && item.bill.paymentStatus === "PAID") {
        throw new DomainError("BILL_NOT_DUE", "Paid bills cannot be edited.");
      }

      const quantityDifference = parsed.quantity - item.quantity;
      if (item.productId) {
        const product = await tx.product.findFirst({
          where: { id: item.productId, businessId: context.businessId },
          select: { name: true, trackInventory: true, category: true }
        });
        const trackInventory = Boolean(product && (product.trackInventory || product.category === "CIGARETTES" || product.category === "BEVERAGES") && !isPreparedBeverageName(product.name));
        if (quantityDifference > 0 && trackInventory) {
          const stockUpdate = await tx.product.updateMany({
            where: {
              id: item.productId,
              businessId: context.businessId,
              stockOnHand: { gte: quantityDifference }
            },
            data: { stockOnHand: { decrement: quantityDifference } }
          });
          if (stockUpdate.count !== 1) {
            throw new DomainError("INSUFFICIENT_STOCK", "Not enough stock available.");
          }
        } else if (quantityDifference < 0 && trackInventory) {
          await tx.product.updateMany({
            where: { id: item.productId, businessId: context.businessId },
            data: { stockOnHand: { increment: Math.abs(quantityDifference) } }
          });
        }
      }

      await tx.billItem.update({
        where: { id: item.id },
        data: {
          quantity: parsed.quantity,
          lineTotalAmount: Math.round(Number(item.unitPriceAmount) * parsed.quantity * 100) / 100
        }
      });
      if (item.bill?.status === "CLOSED") {
        await recalculateClosedBillSnapshots(tx, item.bill.id, Number(item.bill.tableAmountSnapshot));
      }
    });

    revalidatePath("/live-tables");
    revalidatePath("/settings");
    revalidatePath("/billing");
    return { ok: true, message: "Bill item quantity updated." };
  } catch (error) {
    return actionError(error);
  }
}

export async function closeBillAndContinueSessionAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = closeBillAndContinueSessionSchema.parse(input);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const session = await tx.session.findFirst({
        where: { id: parsed.sessionId, businessId: context.businessId, status: { in: ["ACTIVE", "PAUSED"] } },
        include: { bills: { where: { status: "OPEN" }, orderBy: { openedAt: "desc" }, include: { items: true }, take: 1 } }
      });
      const openBill = session?.bills[0];
      if (!session || !openBill) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Open session bill was not found.");
      }

      await closeBill(tx, context.businessId, openBill, Number(session.hourlyRateSnapshot), now, session.startedAt, parsed.applyFoodDiscount);
      const billCount = await tx.bill.count({ where: { businessId: context.businessId, sessionId: session.id } });
      await tx.bill.create({
        data: {
          businessId: context.businessId,
          sessionId: session.id,
          kind: "SESSION",
          status: "OPEN",
          label: `Bill ${billCount + 1}`,
          openedAt: now
        }
      });
    });

    revalidatePath("/live-tables");
    return { ok: true, message: "Bill closed. New bill started." };
  } catch (error) {
    return actionError(error);
  }
}

export async function closeFrameAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = closeFrameSchema.parse(input);
    const now = new Date();
    let finalTotal = 0;

    await prisma.$transaction(async (tx) => {
      const session = await tx.session.findFirst({
        where: { id: parsed.sessionId, businessId: context.businessId, status: { in: ["ACTIVE", "PAUSED"] } },
        include: {
          bills: {
            where: { status: "OPEN" },
            orderBy: { openedAt: "desc" },
            take: 1,
            include: { items: true }
          }
        }
      });
      const openBill = session?.bills[0];
      if (!session || !openBill) {
        throw new DomainError("SESSION_NOT_ACTIVE", "Open session bill was not found.");
      }

      const loser = await tx.sessionPlayer.findFirst({
        where: { id: parsed.loserPlayerId, sessionId: session.id },
        select: { id: true }
      });
      if (!loser) {
        throw new DomainError("PLAYER_NOT_IN_SESSION", "The selected loser is not part of this session.");
      }

      finalTotal = await closeBill(
        tx,
        context.businessId,
        openBill,
        Number(session.hourlyRateSnapshot),
        now,
        session.startedAt,
        parsed.applyFoodDiscount,
        { frameNumber: openBill.frameNumber ?? 1, loserPlayerId: loser.id }
      );

      if (parsed.continueSession) {
        const nextFrameNumber = (openBill.frameNumber ?? 1) + 1;
        await tx.bill.create({
          data: {
            businessId: context.businessId,
            sessionId: session.id,
            kind: "SESSION",
            status: "OPEN",
            label: `Bill ${nextFrameNumber}`,
            frameNumber: nextFrameNumber,
            openedAt: now
          }
        });
      }
    });

    if (!parsed.continueSession) {
      await services().sessions.endSession({
        businessId: context.businessId,
        employeeId: context.employeeId,
        sessionId: parsed.sessionId,
        now
      });
    }

    revalidatePath("/live-tables");
    return {
      ok: true,
      message: parsed.continueSession
        ? "Frame closed. New frame started."
        : `Frame closed. Match ended at ${formatActionMoney(finalTotal)}.`
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function startCounterBillAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = startCounterBillSchema.parse(input);
    await prisma.bill.create({
      data: {
        businessId: context.businessId,
        kind: "COUNTER",
        status: "OPEN",
        label: parsed.label || "Counter bill"
      }
    });
    revalidatePath("/live-tables");
    return { ok: true, message: "Counter bill started." };
  } catch (error) {
    return actionError(error);
  }
}

export async function closeCounterBillAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = closeCounterBillSchema.parse(input);
    const bill = await prisma.bill.findFirst({
      where: { id: parsed.billId, businessId: context.businessId, kind: "COUNTER", status: "OPEN" },
      include: { items: true }
    });
    if (!bill) {
      throw new DomainError("SESSION_NOT_ACTIVE", "Open counter bill was not found.");
    }

    const now = new Date();
    const discount = parsed.applyFoodDiscount ? calculateFoodMenuDiscount(bill.items) : 0;
    const grossItemTotal = roundMoney(bill.items.reduce((total, item) => total + Number(item.lineTotalAmount), 0));
    const itemTotal = roundMoney(grossItemTotal - discount);
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.bill.updateMany({ where: { id: bill.id, status: "OPEN" }, data: { status: "CLOSED", closedAt: now, paymentStatus: "UNPAID" } });
      if (claimed.count !== 1) throw new DomainError("BILL_NOT_FOUND", "This bill has already been closed.");
      if (discount > 0) {
        await tx.billItem.create({ data: foodMenuDiscountBillItem(context.businessId, bill.id, discount) });
      }
      await tx.bill.update({
        where: { id: bill.id },
        data: { tableAmountSnapshot: 0, itemTotalAmountSnapshot: itemTotal, totalAmountSnapshot: itemTotal }
      });
    });
    revalidatePath("/live-tables");
    return { ok: true, message: `Counter bill closed. Total ${formatActionMoney(itemTotal)}.` };
  } catch (error) {
    return actionError(error);
  }
}

export async function recordBillPaymentAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = recordBillPaymentSchema.parse(input);
    const cashAmount = roundMoney(parsed.cashAmount);
    const upiAmount = roundMoney(parsed.upiAmount);
    const paymentAmount = roundMoney(cashAmount + upiAmount);
    if (paymentAmount <= 0) throw new DomainError("INVALID_PAYMENT", "Enter a cash or UPI amount.");

    const result = await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findFirst({
        where: { id: parsed.billId, businessId: context.businessId, status: "CLOSED", paymentStatus: { in: ["UNPAID", "PARTIAL"] } },
        include: { payments: { select: { amount: true } } }
      });
      if (!bill) throw new DomainError("BILL_NOT_DUE", "This bill is not awaiting payment.");

      const paidSoFar = roundMoney(bill.payments.reduce((sum, payment) => sum + Number(payment.amount), 0));
      const balance = roundMoney(Number(bill.totalAmountSnapshot) - paidSoFar);
      if (paymentAmount > balance + 0.001) {
        throw new DomainError("PAYMENT_EXCEEDS_BALANCE", `Payment is greater than the remaining balance of ${formatActionMoney(balance)}.`);
      }

      const payments = [
        ...(cashAmount > 0 ? [{ businessId: context.businessId, billId: bill.id, method: "CASH" as const, amount: cashAmount }] : []),
        ...(upiAmount > 0 ? [{ businessId: context.businessId, billId: bill.id, method: "UPI" as const, amount: upiAmount }] : [])
      ];
      await tx.billPayment.createMany({ data: payments });
      const isPaid = roundMoney(paidSoFar + paymentAmount) >= Number(bill.totalAmountSnapshot) - 0.001;
      await tx.bill.update({ where: { id: bill.id }, data: { paymentStatus: isPaid ? "PAID" : "PARTIAL" } });
      return { isPaid, balance: roundMoney(balance - paymentAmount) };
    }, { isolationLevel: "Serializable" });

    revalidatePath("/billing");
    revalidatePath("/dashboard");
    return { ok: true, message: result.isPaid ? "Payment recorded. Bill is paid." : `Payment recorded. ${formatActionMoney(result.balance)} remains due.` };
  } catch (error) {
    return actionError(error);
  }
}

export async function recordSessionPlayerPaymentAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "bills.manage");
    const parsed = recordSessionPlayerPaymentSchema.parse(input);
    const cashAmount = roundMoney(parsed.cashAmount);
    const upiAmount = roundMoney(parsed.upiAmount);
    const paymentAmount = roundMoney(cashAmount + upiAmount);
    if (paymentAmount <= 0) throw new DomainError("INVALID_PAYMENT", "Enter a cash or UPI amount.");

    const result = await prisma.$transaction(async (tx) => {
      const player = await tx.sessionPlayer.findFirst({
        where: { id: parsed.playerId, sessionId: parsed.sessionId, session: { businessId: context.businessId } },
        select: { id: true, name: true }
      });
      if (!player) throw new DomainError("PLAYER_NOT_IN_SESSION", "The selected player is not part of this session.");

      const bills = await tx.bill.findMany({
        where: { businessId: context.businessId, sessionId: parsed.sessionId, status: "CLOSED", loserPlayerId: player.id },
        orderBy: [{ frameNumber: "asc" }, { closedAt: "asc" }],
        select: {
          id: true,
          totalAmountSnapshot: true,
          paymentStatus: true,
          payments: { select: { amount: true } }
        }
      });
      const balances = bills.map((bill) => {
        const total = Number(bill.totalAmountSnapshot);
        const paid = bill.paymentStatus === "PAID" && bill.payments.length === 0
          ? total
          : roundMoney(bill.payments.reduce((sum, payment) => sum + Number(payment.amount), 0));
        return { bill, balance: roundMoney(Math.max(0, total - paid)), paid };
      }).filter((entry) => entry.balance > 0);
      const totalBalance = roundMoney(balances.reduce((sum, entry) => sum + entry.balance, 0));
      if (paymentAmount > totalBalance + 0.001) {
        throw new DomainError("PAYMENT_EXCEEDS_BALANCE", `Payment is greater than ${player.name}'s remaining balance of ${formatActionMoney(totalBalance)}.`);
      }

      let remainingCash = cashAmount;
      let remainingUpi = upiAmount;
      for (const entry of balances) {
        const cashForBill = roundMoney(Math.min(remainingCash, entry.balance));
        remainingCash = roundMoney(remainingCash - cashForBill);
        const upiForBill = roundMoney(Math.min(remainingUpi, entry.balance - cashForBill));
        remainingUpi = roundMoney(remainingUpi - upiForBill);
        const paymentRows = [
          ...(cashForBill > 0 ? [{ businessId: context.businessId, billId: entry.bill.id, method: "CASH" as const, amount: cashForBill }] : []),
          ...(upiForBill > 0 ? [{ businessId: context.businessId, billId: entry.bill.id, method: "UPI" as const, amount: upiForBill }] : [])
        ];
        if (paymentRows.length > 0) {
          await tx.billPayment.createMany({ data: paymentRows });
        }
        const billPaidAfter = roundMoney(entry.paid + cashForBill + upiForBill);
        await tx.bill.update({
          where: { id: entry.bill.id },
          data: { paymentStatus: billPaidAfter >= Number(entry.bill.totalAmountSnapshot) - 0.001 ? "PAID" : "PARTIAL" }
        });
        if (remainingCash <= 0 && remainingUpi <= 0) break;
      }

      return {
        playerName: player.name,
        remainingBalance: roundMoney(totalBalance - paymentAmount)
      };
    }, { isolationLevel: "Serializable" });

    revalidatePath("/billing");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: result.remainingBalance > 0
        ? `Payment recorded for ${result.playerName}. ${formatActionMoney(result.remainingBalance)} remains due.`
        : `Payment recorded for ${result.playerName}. Balance is fully paid.`
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateTableStatusAction(input: unknown): Promise<ActionResult> {
  try {
    const context = await getCurrentEmployeeContext();
    requirePermission(context, "tables.update_status");
    const parsed = tableStatusSchema.parse(input);
    await services().tables.updateOperationalStatus({ ...parsed, businessId: context.businessId, employeeId: context.employeeId });
    revalidatePath("/live-tables");
    return { ok: true, message: "Table status updated." };
  } catch (error) {
    return actionError(error);
  }
}

async function closeBill(
  tx: Prisma.TransactionClient,
  businessId: string,
  bill: {
    id: string;
    label: string | null;
    sessionId: string | null;
    kind: "SESSION" | "COUNTER";
    openedAt: Date;
    items: Array<{ nameSnapshot: string; category: "FOOD" | "CAFE" | "CIGARETTES" | "BEVERAGES"; lineTotalAmount: unknown }>;
  },
  hourlyRate: number,
  closedAt: Date,
  sessionStartedAt: Date,
  applyFoodDiscount: boolean,
  frame?: { frameNumber: number; loserPlayerId: string }
) {
  const foodDiscount = applyFoodDiscount ? calculateFoodMenuDiscount(bill.items) : 0;
  const discountLine = foodDiscount > 0 ? foodMenuDiscountBillItem(businessId, bill.id, foodDiscount) : null;
  const pauses = bill.sessionId
    ? await tx.sessionPause.findMany({ where: { sessionId: bill.sessionId }, select: { pausedAt: true, resumedAt: true } })
    : [];
  const hasOpenPause = pauses.some((pause) => !pause.resumedAt);
  const sessionPause = bill.sessionId && !hasOpenPause
    ? await tx.session.findUnique({ where: { id: bill.sessionId }, select: { pausedAt: true, status: true } })
    : null;
  const billPauses = [...pauses];
  if (sessionPause?.status === "PAUSED" && sessionPause.pausedAt) {
    billPauses.push({ pausedAt: sessionPause.pausedAt, resumedAt: null });
  }
  const itemTotal = roundMoney(bill.items.reduce((total, item) => total + Number(item.lineTotalAmount), 0) - foodDiscount);
  const tableAmount =
    bill.kind === "SESSION"
      ? calculateBillSegmentTableAmount({
          startedAt: bill.label === "Bill 1" && bill.sessionId ? sessionStartedAt : bill.openedAt,
          endedAt: closedAt,
          hourlyRate,
          pauses: billPauses
        })
      : 0;
  const total = roundMoney(itemTotal + tableAmount);
  const claimed = await tx.bill.updateMany({ where: { id: bill.id, status: "OPEN" }, data: { status: "CLOSED", closedAt, paymentStatus: "UNPAID" } });
  if (claimed.count !== 1) {
    throw new DomainError("BILL_NOT_FOUND", "This bill has already been closed.");
  }
  if (discountLine) {
    await tx.billItem.create({ data: discountLine });
  }
  await tx.bill.update({
    where: { id: bill.id },
    data: {
      tableAmountSnapshot: tableAmount,
      itemTotalAmountSnapshot: itemTotal,
      totalAmountSnapshot: total,
      ...(frame ? { frameNumber: frame.frameNumber, loserPlayerId: frame.loserPlayerId } : {})
    }
  });
  return total;
}

async function recalculateClosedBillSnapshots(
  tx: Prisma.TransactionClient,
  billId: string,
  tableAmountSnapshot: number
) {
  const items = await tx.billItem.findMany({
    where: { billId },
    select: { lineTotalAmount: true }
  });
  const itemTotalAmountSnapshot = roundMoney(items.reduce((sum, item) => sum + Number(item.lineTotalAmount), 0));
  await tx.bill.update({
    where: { id: billId },
    data: {
      itemTotalAmountSnapshot,
      totalAmountSnapshot: roundMoney(tableAmountSnapshot + itemTotalAmountSnapshot)
    }
  });
}

function ps5PricingGroup(memberCount: number) {
  return `players-${memberCount}`;
}

function roundMoney(amount: number) {
  return Math.round(amount * 100) / 100;
}

function formatActionMoney(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
}
