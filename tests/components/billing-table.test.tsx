import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BillingTable } from "@/features/billing/components/billing-table";
import type { BillingRecord } from "@/features/billing/types";

describe("BillingTable", () => {
  const mockRecords: BillingRecord[] = [
    {
      id: "bill_1",
      label: "Bill 1",
      kind: "SESSION",
      status: "CLOSED",
      paymentStatus: "UNPAID",
      tableNumber: "P1",
      sessionLabel: "15 Jan → 11:30",
      openedAt: "2026-01-15T10:00:00.000Z",
      closedAt: "2026-01-15T11:30:00.000Z",
      totalAmount: 315,
      tableAmount: 175,
      tableDurationMinutes: 90,
      tableHourlyRate: 400,
      itemTotal: 140,
      items: [
        { id: "item_1", name: "Tea", category: "FOOD" as const, quantity: 2, unitPrice: 30, lineTotal: 60 },
        { id: "item_2", name: "Water Bottle", category: "BEVERAGES" as const, quantity: 2, unitPrice: 20, lineTotal: 40 }
      ],
      categorySummaries: [
        { category: "FOOD" as const, total: 60 },
        { category: "BEVERAGES" as const, total: 40 }
      ],
      assignedStaffName: "Aarav Manager",
      customerName: "Riya Shah",
      customerPhone: "9876543210",
      frameNumber: 1,
      loserPlayerName: "Ajinkya"
    },
    {
      id: "bill_2",
      label: "Morning counter order",
      kind: "COUNTER",
      status: "CLOSED",
      paymentStatus: "PAID",
      tableNumber: null,
      sessionLabel: null,
      openedAt: "2026-01-15T14:00:00.000Z",
      closedAt: "2026-01-15T14:05:00.000Z",
      totalAmount: 80,
      tableAmount: 0,
      tableDurationMinutes: 0,
      tableHourlyRate: 0,
      itemTotal: 80,
      items: [{ id: "item_3", name: "Sandwich", category: "FOOD" as const, quantity: 1, unitPrice: 80, lineTotal: 80 }],
      categorySummaries: [{ category: "FOOD" as const, total: 80 }],
      assignedStaffName: "Riya Staff",
      customerName: null,
      customerPhone: null
    }
  ];

  it("renders receipt-oriented billing labels", () => {
    render(<BillingTable records={mockRecords} expandedId={null} onToggle={() => {}} />);

    expect(screen.getByText("Bills")).toBeInTheDocument();
    expect(screen.getAllByText("Table time").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Table charge").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Items").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Total").length).toBeGreaterThan(0);
  });

  it("renders bill rows with key details", () => {
    render(<BillingTable records={mockRecords} expandedId={null} onToggle={() => {}} />);

    // Check the row content exists
    expect(screen.getByText("Table session")).toBeInTheDocument();
    expect(screen.getByText("Morning counter order")).toBeInTheDocument();
    expect(screen.getByText("Riya Shah")).toBeInTheDocument();
    expect(screen.getByText(/P1/)).toBeInTheDocument();
    expect(screen.getByText("₹315.00")).toBeInTheDocument();
    expect(screen.getByText("₹80.00")).toBeInTheDocument();
  });

  it("keeps redundant status badges out of the receipt list", () => {
    render(<BillingTable records={mockRecords} expandedId={null} onToggle={() => {}} />);

    expect(screen.queryByText("Open")).not.toBeInTheDocument();
  });

  it("shows item count and item total per row", () => {
    render(<BillingTable records={mockRecords} expandedId={null} onToggle={() => {}} />);

    expect(screen.getByText("2 items · ₹140.00")).toBeInTheDocument();
    expect(screen.getByText("1 item · ₹80.00")).toBeInTheDocument();
  });

  it("shows customer name in expanded row when expanded", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_1" onToggle={() => {}} />);

    // Customer appears in expanded detail section (bold text)
    const rows = screen.getAllByText("Riya Shah");
    expect(rows).toHaveLength(2);
    expect(screen.getByText("9876543210")).toBeInTheDocument();
    expect(screen.getByText("Summary")).toBeInTheDocument();
  });

  it("shows item breakdown in expanded row", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_1" onToggle={() => {}} />);

    expect(screen.getByText("Item Breakdown")).toBeInTheDocument();
    expect(screen.getByText("Tea")).toBeInTheDocument();
    expect(screen.getAllByText("Table time").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1h 30m 00s · ₹400.00/hr").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Grand total").length).toBeGreaterThan(0);
    // Check that the unit price is rendered (unique to this row)
    expect(screen.getByText("₹30.00 each")).toBeInTheDocument();
  });

  it("shows category breakdown in expanded row", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_1" onToggle={() => {}} />);

    expect(screen.getByText("By Category")).toBeInTheDocument();
    // Check category summary amounts are present
    const amountElements = screen.getAllByText("₹60.00");
    expect(amountElements.length).toBe(2); // Item breakdown + category summary
  });

  it("shows walk-in when no customer name", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_2" onToggle={() => {}} />);

    expect(screen.getByText("Walk-in")).toBeInTheDocument();
  });

  it("shows session label in expanded row", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_1" onToggle={() => {}} />);

    expect(screen.getByText("15 Jan → 11:30")).toBeInTheDocument();
  });

  it("labels frame payment collection with the losing player", () => {
    render(<BillingTable records={mockRecords} expandedId="bill_1" onToggle={() => {}} />);

    expect(screen.getByText("Payment · Ajinkya")).toBeInTheDocument();
  });

  it("shows the frame loser and avoids repeating the table amount", () => {
    const sessionRecord: BillingRecord = {
      ...mockRecords[0],
      id: "session_1",
      sessionId: "session_1",
      frameNumber: null,
      loserPlayerName: null,
      frames: [{
        id: "frame_1",
        frameNumber: 1,
        openedAt: "2026-01-15T10:00:00.000Z",
        closedAt: "2026-01-15T10:02:59.000Z",
        tableDurationSeconds: 179,
        tableAmount: 9,
        itemTotal: 0,
        totalAmount: 9,
        paymentStatus: "UNPAID",
        paidAmount: 0,
        remainingAmount: 9,
        loserPlayerId: "player_1",
        loserPlayerName: "Ajinkya",
        payments: []
      }],
      playerTotals: [{
        playerId: "player_1",
        name: "Ajinkya",
        lostFrames: 1,
        dueAmount: 9,
        paidAmount: 0,
        remainingAmount: 9,
        paymentStatus: "UNPAID",
        payments: []
      }]
    };

    render(<BillingTable records={[sessionRecord]} expandedId="session_1" onToggle={() => {}} />);

    expect(screen.getByText("Loser:")).toBeInTheDocument();
    expect(screen.getAllByText("Ajinkya").length).toBeGreaterThan(0);
    expect(screen.getByText("2m 59s")).toBeInTheDocument();
    expect(screen.queryByText("2m 59s · Table ₹9.00")).not.toBeInTheDocument();
  });

  it("renders empty state when no records", () => {
    render(<BillingTable records={[]} expandedId={null} onToggle={() => {}} />);

    expect(screen.getByText("No bills found")).toBeInTheDocument();
  });

  it("shows add and edit item controls for an unpaid closed bill", () => {
    render(<BillingTable records={mockRecords} products={[{ id: "p1", name: "Cigarette", category: "CIGARETTES", priceAmount: 20, trackInventory: true, stockOnHand: 5, stockUnit: "sticks", unitsPerPack: 1 }]} expandedId="bill_1" onToggle={() => {}} />);

    expect(screen.getByRole("button", { name: "Add item to bill" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit bill items" })).toBeInTheDocument();
  });

  it("does not show item mutation controls for a paid bill", () => {
    render(<BillingTable records={mockRecords} products={[]} expandedId="bill_2" onToggle={() => {}} />);

    expect(screen.queryByRole("button", { name: "Add item to bill" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit bill items" })).not.toBeInTheDocument();
    expect(screen.getByText("Paid bills are locked")).toBeInTheDocument();
  });
});
