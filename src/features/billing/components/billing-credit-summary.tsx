import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { BillingCreditAccount } from "../types";

export function BillingCreditSummary({ accounts }: { accounts: BillingCreditAccount[] }) {
  if (accounts.length === 0) return null;

  return (
    <section className="rounded-2xl border border-amber-300/20 bg-amber-400/[0.05] p-4" aria-label="Due by person">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-black text-white">Due by person</h2>
          <p className="mt-1 text-xs text-slate-400">Outstanding balances grouped by the name recorded at the table.</p>
        </div>
        <span className="text-xs font-bold text-amber-200">{accounts.length} {accounts.length === 1 ? "person" : "people"}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.map((account) => {
          const query = new URLSearchParams({ kind: "DUE", q: account.name }).toString();
          const frameText = account.lostFrames > 0
            ? `${account.lostFrames} ${account.lostFrames === 1 ? "frame" : "frames"}`
            : `${account.billCount} ${account.billCount === 1 ? "bill" : "bills"}`;
          return (
            <article key={account.name} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-white">{account.name}</h3>
                  <p className="mt-1 text-xs text-slate-400">{frameText} due</p>
                </div>
                <strong className="shrink-0 text-lg font-black text-amber-200">{formatMoney(account.remainingAmount)}</strong>
              </div>
              <Link
                href={`/billing?${query}`}
                aria-label={`View dues for ${account.name}`}
                className="mt-3 inline-flex text-xs font-bold text-lime-200 hover:text-lime-100"
              >
                View dues →
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
