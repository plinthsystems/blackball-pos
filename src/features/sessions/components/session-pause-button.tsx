"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { pauseSessionAction, resumeSessionAction } from "@/features/live-tables/actions";
import type { LiveSessionStatus } from "@/features/live-tables/types";

export function SessionPauseButton({ sessionId, status }: { sessionId: string; status: LiveSessionStatus }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isPaused = status === "PAUSED";

  function togglePause() {
    setError(null);
    startTransition(async () => {
      const action = isPaused ? resumeSessionAction : pauseSessionAction;
      const result = await action({ sessionId });
      if (!result.ok) setError(result.message);
    });
  }

  return (
    <>
      <Button
        type="button"
        variant={isPaused ? "primary" : "ghost"}
        className="h-9 px-3"
        disabled={isPending}
        aria-label={`${isPaused ? "Resume" : "Pause"} session`}
        onClick={togglePause}
      >
        {isPending ? (isPaused ? "Resuming…" : "Pausing…") : isPaused ? "Resume" : "Pause"}
      </Button>
      {error ? <span role="alert" className="self-center text-xs text-rose-300">{error}</span> : null}
    </>
  );
}
