"use client";

import { useState, useTransition } from "react";
import { closeFrameAction } from "@/features/live-tables/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Snackbar } from "@/components/ui/snackbar";
import { formatMoney } from "@/lib/money";
import type { SessionPlayerSummary, SessionPlayerTotal } from "@/features/live-tables/types";

export function CloseFrameDialog({
  sessionId,
  tableNumber,
  players,
  currentBillTotal,
  playerTotals,
  open,
  onOpenChange
}: {
  sessionId: string;
  tableNumber: string;
  players: SessionPlayerSummary[];
  currentBillTotal: number;
  playerTotals: SessionPlayerTotal[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [selectedLoserId, setSelectedLoserId] = useState(players[0]?.id ?? "");
  const [applyFoodDiscount, setApplyFoodDiscount] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function closeFrame(continueSession: boolean) {
    if (!selectedLoserId) {
      setMessage("Select the player who lost this frame.");
      return;
    }
    startTransition(async () => {
      const result = await closeFrameAction({
        sessionId,
        loserPlayerId: selectedLoserId,
        continueSession,
        applyFoodDiscount
      });
      setMessage(result.message);
      if (result.ok) {
        setApplyFoodDiscount(false);
        onOpenChange(false);
      }
    });
  }

  return (
    <>
      <Dialog open={open} title={`Close frame · ${tableNumber}`} onOpenChange={onOpenChange}>
        <div className="space-y-4">
          <div className="rounded-material border border-lime-300/20 bg-slate-900/80 p-3 text-sm text-slate-200">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Frame bill</p>
            <strong className="mt-1 block text-xl text-white">{formatMoney(currentBillTotal)}</strong>
            <p className="mt-1 text-xs text-slate-400">Select the loser. This frame’s bill will be assigned to them.</p>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-200">Who lost this frame?</legend>
            {players.map((player) => (
              <label key={player.id} className="flex cursor-pointer items-center gap-3 rounded-material border border-slate-700 bg-slate-900/70 p-3 text-sm text-slate-200">
                <input
                  type="radio"
                  name={`loser-${sessionId}`}
                  value={player.id}
                  checked={selectedLoserId === player.id}
                  onChange={() => setSelectedLoserId(player.id)}
                  aria-label={player.name}
                  className="h-4 w-4 accent-lime-400"
                />
                <span className="font-semibold">{player.name}</span>
                <span className="ml-auto text-xs text-slate-400">{playerTotals.find((total) => total.playerId === player.id)?.lostFrames ?? 0} prior losses</span>
              </label>
            ))}
          </fieldset>
          <label className="flex cursor-pointer items-start gap-3 rounded-material border border-slate-700 bg-slate-900/80 p-3 text-sm text-slate-200">
            <input type="checkbox" checked={applyFoodDiscount} onChange={(event) => setApplyFoodDiscount(event.target.checked)} className="mt-0.5 h-4 w-4 accent-lime-400" />
            <span><strong className="block">Apply 20% food menu discount</strong><span className="text-xs text-slate-400">Food and cafe items only.</span></span>
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={isPending} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" disabled={isPending} onClick={() => closeFrame(false)}>{isPending ? "Closing…" : "End match"}</Button>
            <Button type="button" variant="primary" disabled={isPending} onClick={() => closeFrame(true)}>{isPending ? "Closing…" : "Start next frame"}</Button>
          </div>
        </div>
      </Dialog>
      <Snackbar message={message} tone={message?.startsWith("Frame closed.") ? "success" : "danger"} />
    </>
  );
}
