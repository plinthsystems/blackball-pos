import { describe, expect, it } from "vitest";
import { calculateBillSegmentTableAmount, combineBillSummaries, summarizeBill } from "@/server/domain/bill-summary";

describe("summarizeBill", () => {
  it("splits a one-bill session into table and product category totals", () => {
    const summary = summarizeBill({
      tableAmount: 175,
      items: [
        { category: "FOOD", lineTotalAmount: 80 },
        { category: "BEVERAGES", lineTotalAmount: 40 },
        { category: "CIGARETTES", lineTotalAmount: 20 },
        { category: "FOOD", lineTotalAmount: 40 }
      ]
    });

    expect(summary.tableAmount).toBe(175);
    expect(summary.categoryTotals).toEqual({
      FOOD: 120,
      CIGARETTES: 20,
      BEVERAGES: 40
    });
    expect(summary.itemTotal).toBe(180);
    expect(summary.grandTotal).toBe(355);
  });

  it("calculates a closed bill segment from exact elapsed minutes", () => {
    const amount = calculateBillSegmentTableAmount({
      startedAt: new Date("2026-07-27T10:00:00.000Z"),
      endedAt: new Date("2026-07-27T10:42:15.000Z"),
      hourlyRate: 350
    });

    expect(amount).toBe(247);
  });

  it("keeps counter bills free of table time", () => {
    const summary = summarizeBill({
      tableAmount: 0,
      items: [{ category: "CAFE", lineTotalAmount: 80 }]
    });

    expect(summary.tableAmount).toBe(0);
    expect(summary.itemTotal).toBe(80);
    expect(summary.grandTotal).toBe(80);
  });

  it("combines closed frame bills with the current frame into a match total", () => {
    const summary = combineBillSummaries([
      { ...summarizeBill({ tableAmount: 4, items: [] }), tableDurationSeconds: 60 },
      { ...summarizeBill({ tableAmount: 4, items: [{ category: "BEVERAGES", lineTotalAmount: 5 }] }), tableDurationSeconds: 60 },
      { ...summarizeBill({ tableAmount: 2, items: [] }), tableDurationSeconds: 30 }
    ]);

    expect(summary).toEqual({
      tableAmount: 10,
      categoryTotals: { FOOD: 0, CIGARETTES: 0, BEVERAGES: 5 },
      discountAmount: 0,
      itemSubtotal: 5,
      itemTotal: 5,
      grandTotal: 15,
      tableDurationSeconds: 150
    });
  });
});
