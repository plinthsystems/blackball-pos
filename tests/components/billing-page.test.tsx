import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BillingPage } from "@/features/billing/components/billing-page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/billing",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}));

describe("BillingPage", () => {
  it("renders a clear billing header and closed-bill empty state", () => {
    render(
      <BillingPage
        data={{
          records: [],
          total: 0,
          creditAccounts: [],
          filters: {},
          staffOptions: [],
          tables: []
        }}
      />
    );

    expect(screen.getByRole("heading", { name: "Billing" })).toBeInTheDocument();
    expect(screen.getByText("Ended sessions stay due until the full payment is recorded.")).toBeInTheDocument();
    expect(screen.getByText("No bills found")).toBeInTheDocument();
    expect(screen.getByText("Try a different date range or bill type.")).toBeInTheDocument();
    expect(screen.queryByText("The Nine Snooker & Cafe")).not.toBeInTheDocument();
  });

  it("shows the remaining due balance by person", () => {
    render(
      <BillingPage
        data={{
          records: [],
          total: 0,
          creditAccounts: [{ name: "Ajinkya", remainingAmount: 350, billCount: 2, lostFrames: 2 }],
          filters: {},
          staffOptions: [],
          tables: []
        }}
      />
    );

    expect(screen.getByRole("heading", { name: "Due by person" })).toBeInTheDocument();
    expect(screen.getByText("Ajinkya")).toBeInTheDocument();
    expect(screen.getByText("₹350.00")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view dues for ajinkya/i })).toHaveAttribute("href", "/billing?kind=DUE&q=Ajinkya");
  });
});
