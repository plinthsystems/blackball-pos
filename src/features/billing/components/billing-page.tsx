"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import { BillingFilters } from "./billing-filters";
import { BillingTable } from "./billing-table";
import { BillingCreditSummary } from "./billing-credit-summary";
import type { BillingPageData } from "../types";

export function BillingPage({ data }: { data: BillingPageData }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const toggle = (id: string) => {
    startTransition(() => {
      setExpandedId((prev) => (prev === id ? null : id));
    });
  };

  // Pagination
  const currentPage = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;
  const totalPages = Math.ceil(data.total / (data.filters.pageSize ?? 50));
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-white">Billing</h1>
          <p className="mt-1 text-sm text-slate-400">Ended sessions stay due until the full payment is recorded.</p>
        </div>
      </div>
      <BillingFilters />
      <BillingCreditSummary accounts={data.creditAccounts} />

      <BillingTable records={data.records} products={data.products ?? []} expandedId={expandedId} onToggle={toggle} />

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <p className="text-sm text-slate-400">
            Page {currentPage} of {totalPages}
          </p>
          <div className="flex gap-2">
            {currentPage > 1 && (
              <Link href={`${pathname}?${new URLSearchParams({ ...Object.fromEntries(searchParams.entries()), page: String(currentPage - 1) }).toString()}`}>
                <button
                  type="button"
                  disabled={isPending}
                  className="rounded-material border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-bold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  ← Previous
                </button>
              </Link>
            )}
            {currentPage < totalPages && (
              <Link href={`${pathname}?${new URLSearchParams({ ...Object.fromEntries(searchParams.entries()), page: String(currentPage + 1) }).toString()}`}>
                <button
                  type="button"
                  disabled={isPending}
                  className="rounded-material border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-bold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  Next →
                </button>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
