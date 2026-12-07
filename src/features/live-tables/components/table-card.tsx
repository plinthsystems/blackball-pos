"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { formatClockTime } from "@/lib/time";
import type { LiveTableCardData, LiveTableGameType, LiveTableStatus, ProductCategory } from "../types";
import { TableStatusMenu } from "./table-status-menu";
import { BookingCountdown } from "./booking-countdown";
import { StartWalkInDialog } from "@/features/sessions/components/start-walk-in-dialog";
import { EndSessionDialog } from "@/features/sessions/components/end-session-dialog";
import { CloseFrameDialog } from "@/features/sessions/components/close-frame-dialog";
import { EditBillItemsDialog } from "@/features/sessions/components/edit-bill-items-dialog";
import { SessionPauseButton } from "@/features/sessions/components/session-pause-button";
import { LiveClock } from "./live-clock";

const statusTone: Record<LiveTableStatus, "neutral" | "success" | "warning" | "danger" | "info"> = {
  AVAILABLE: "success",
  RESERVED: "info",
  OCCUPIED: "warning",
  CLEANING: "neutral",
  MAINTENANCE: "danger",
  BLOCKED: "neutral"
};

const statusLabel: Record<LiveTableStatus, string> = {
  AVAILABLE: "Available",
  RESERVED: "Reserved",
  OCCUPIED: "Occupied",
  CLEANING: "Cleaning",
  MAINTENANCE: "Maintenance",
  BLOCKED: "Blocked"
};

const billCategoryLabels: Record<ProductCategory, string> = {
  FOOD: "Food",
  CAFE: "Food",
  CIGARETTES: "Cigarettes",
  BEVERAGES: "Beverages"
};

const billCategories: Array<"FOOD" | "CIGARETTES" | "BEVERAGES"> = ["FOOD", "CIGARETTES", "BEVERAGES"];

const gameTypeLabel: Record<LiveTableGameType, string> = {
  POOL: "Pool",
  SNOOKER: "Snooker",
  PS5: "PS5"
};

export function TableCard({ table, onAddItems, isHqAdmin }: { table: LiveTableCardData; onAddItems: (billId: string, label: string) => void; isHqAdmin?: boolean }) {
  const router = useRouter();
  const [startOpen, setStartOpen] = useState(false);
  const [editItemsOpen, setEditItemsOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [closeFrameOpen, setCloseFrameOpen] = useState(false);
  const [billDetailsOpen, setBillDetailsOpen] = useState(false);
  const session = table.status === "OCCUPIED" ? table.currentSession : null;
  const bill = session?.currentBill ?? null;
  const sessionSummary = session?.sessionSummary ?? (session ? { ...session.billSummary, tableDurationSeconds: session.elapsedSeconds } : null);
  const sessionRate = session?.hourlyRateSnapshot ?? table.hourlyRate;
  const stationRateLabel =
    table.gameType === "PS5" && session?.ps5MemberCount
      ? `${session.ps5MemberCount} ${session.ps5MemberCount === 1 ? "member" : "members"} · ${formatMoney(sessionRate)}/hr`
      : `${gameTypeLabel[table.gameType]} · ${formatMoney(sessionRate)}/hr`;

  return (
    <article
      className={
        session
          ? "relative overflow-hidden rounded-material border border-lime-300/35 bg-slate-950 p-4 text-slate-100 shadow-[0_0_34px_rgba(34,197,94,0.18)]"
          : "rounded-material border border-slate-700/70 bg-slate-900/80 p-4 text-slate-100 shadow-sm"
      }
    >
      {session ? <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-lime-300 via-cyan-300 to-amber-300" /> : null}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black tracking-normal text-white">{session?.customerName || table.number}</h2>
          <p className={session ? "text-sm font-semibold text-lime-100/80" : "text-sm text-slate-400"}>
            {session ? `${table.number} · ${stationRateLabel}` : stationRateLabel}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          <Badge tone={statusTone[table.status]}>{statusLabel[table.status]}</Badge>
          {session?.status === "PAUSED" ? <Badge tone="neutral">Paused · not charging</Badge> : null}
        </div>
      </div>
      {table.upcomingBooking ? (
        <BookingCountdown
          startsAt={table.upcomingBooking.startsAt}
          endsAt={table.upcomingBooking.endsAt}
          customerName={table.upcomingBooking.customerName}
          status={table.upcomingBooking.status}
        />
      ) : null}
      <div className={session ? "mt-4 min-h-24 text-sm text-slate-200" : "mt-4 min-h-24 text-sm text-slate-300"}>
        {session ? (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 rounded-material border border-lime-300/20 bg-white/[0.04] p-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-200/70">Playing now</p>
                {!session.customerName ? <p className="mt-1 text-sm font-semibold text-white">Walk-in customer</p> : null}
                <p className="text-xs text-slate-400">Staff {session.assignedStaffName ?? "Unassigned"}</p>
              </div>
              <LiveClock initialSeconds={session.elapsedSeconds} variant="digital" isRunning={session.status === "ACTIVE"} />
            </div>
            <p className="text-xs text-slate-400">Started {formatClockTime(new Date(session.startedAt))}</p>
            {session.players?.length ? (
              <div className="rounded-material border border-cyan-300/20 bg-cyan-400/[0.05] p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200/80">Frame {session.currentFrameNumber ?? 1}</p>
                  <p className="text-xs text-slate-400">Loser pays this frame</p>
                </div>
                <div className="mt-2 grid gap-1 text-xs text-slate-300">
                  {(session.playerTotals ?? session.players.map((player) => ({ playerId: player.id, name: player.name, lostFrames: 0, dueAmount: 0 }))).map((total) => (
                    <div key={total.playerId} className="flex justify-between gap-3">
                      <span>{total.name} · {total.lostFrames} {total.lostFrames === 1 ? "frame" : "frames"}</span>
                      <strong className="text-white">{formatMoney(total.dueAmount)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="rounded-material border border-slate-700 bg-slate-900/90 p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">{bill?.label ?? "Current bill"}</span>
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-lime-200/70">Total so far</p>
                  <strong className="text-xl text-white">{formatMoney(sessionSummary?.grandTotal ?? 0)}</strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-700/70 pt-2 text-xs text-slate-400">
                <span>Table time <strong className="text-slate-200">{formatDuration(sessionSummary?.tableDurationSeconds ?? 0)}</strong></span>
                <span>Table charge <strong className="text-slate-200">{formatMoney(sessionSummary?.tableAmount ?? 0)}</strong></span>
                <span>Items <strong className="text-slate-200">{formatMoney(sessionSummary?.itemTotal ?? 0)}</strong></span>
              </div>
              <button
                type="button"
                className="mt-3 text-xs font-semibold text-cyan-200 transition hover:text-white"
                aria-expanded={billDetailsOpen}
                onClick={() => setBillDetailsOpen((open) => !open)}
              >
                {billDetailsOpen ? "Hide bill details" : "Show bill details"}
              </button>
              {billDetailsOpen ? (
                <div className="mt-3 space-y-3 border-t border-slate-700/70 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <BillMetric label="Current frame table" amount={session.billSummary.tableAmount} />
                    <BillMetric label="Match table charge" amount={sessionSummary?.tableAmount ?? 0} />
                    {billCategories.map((category) => (
                      <BillMetric key={category} label={billCategoryLabels[category]} amount={session.billSummary.categoryTotals[category]} />
                    ))}
                  </div>
                  {bill?.items.length ? (
                    <div className="space-y-1 rounded-material border border-slate-700 bg-slate-950/70 p-3">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Ordered items</p>
                      {bill.items.map((item) => (
                        <div key={item.id} className="flex justify-between gap-3">
                          <span>{item.name} x{item.quantity}</span>
                          <strong>{formatMoney(item.lineTotalAmount)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {table.recentBill ? <p className="font-medium text-slate-200">Last total {formatMoney(table.recentBill.summary.grandTotal)}</p> : null}
          </div>
        )}
      </div>
      {!isHqAdmin ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {session ? (
            <>
              <SessionPauseButton sessionId={session.id} status={session.status} />
              <Button className="h-9 px-3" aria-label={`Add items for station ${table.number}`} onClick={() => { if (bill) onAddItems(bill.id, table.number); }}>
                Add items
              </Button>
              {bill?.items.length ? (
                <Button className="h-9 px-3" aria-label={`Edit bill items for station ${table.number}`} onClick={() => setEditItemsOpen(true)}>
                  Edit items
                </Button>
              ) : null}
              {session.players?.length ? (
                <Button variant="primary" className="h-9 px-3" aria-label={`Close frame for station ${table.number}`} onClick={() => setCloseFrameOpen(true)}>
                  Close frame
                </Button>
              ) : (
                <Button variant="primary" className="h-9 px-3" aria-label={`Stop session for station ${table.number}`} onClick={() => setEndOpen(true)}>
                  Stop
                </Button>
              )}
            </>
          ) : table.status === "AVAILABLE" ? (
            <Button variant="primary" className="h-9 px-3" aria-label={`Start session for station ${table.number}`} onClick={() => setStartOpen(true)}>
              Start
            </Button>
          ) : null}
          <TableStatusMenu table={table} />
        </div>
      ) : (
        <div className="mt-4 pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-amber-300 font-semibold">
          <span>👑 Read-Only HQ Oversight</span>
          <span className="text-[10px] text-slate-400 font-normal">Counter actions disabled for HQ</span>
        </div>
      )}
      <StartWalkInDialog
        tableId={table.id}
        tableNumber={table.number}
        gameType={table.gameType}
        open={startOpen}
        onOpenChange={setStartOpen}
      />
      {session ? (
        <>
          {bill ? (
            <EditBillItemsDialog
              billLabel={table.number}
              items={bill.items}
              open={editItemsOpen}
              onOpenChange={setEditItemsOpen}
            />
          ) : null}
          <EndSessionDialog sessionId={session.id} tableNumber={table.number} open={endOpen} onOpenChange={setEndOpen} />
          {session.players?.length ? (
            <CloseFrameDialog
              sessionId={session.id}
              tableNumber={table.number}
              players={session.players}
              currentBillTotal={session.billSummary.grandTotal}
              playerTotals={session.playerTotals ?? []}
              open={closeFrameOpen}
              onOpenChange={setCloseFrameOpen}
            />
          ) : null}
        </>
      ) : null}
    </article>
  );
}

function BillMetric({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="rounded-material border border-slate-700/80 bg-slate-950/70 px-3 py-2">
      <p className="text-xs text-slate-400">{label}</p>
      <strong className="text-sm text-white">{formatMoney(amount)}</strong>
    </div>
  );
}

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}
