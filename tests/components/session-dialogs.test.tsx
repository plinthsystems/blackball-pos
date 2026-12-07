import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StartWalkInDialog } from "@/features/sessions/components/start-walk-in-dialog";
import { CloseFrameDialog } from "@/features/sessions/components/close-frame-dialog";
import { StartCounterBillDialog } from "@/features/sessions/components/start-counter-bill-dialog";

const actions = vi.hoisted(() => ({
  startCounterBillAction: vi.fn(),
  startWalkInSessionAction: vi.fn(),
  closeFrameAction: vi.fn()
}));

vi.mock("@/features/live-tables/actions", () => ({
  startCounterBillAction: actions.startCounterBillAction,
  startWalkInSessionAction: actions.startWalkInSessionAction,
  closeFrameAction: actions.closeFrameAction
}));

describe("StartWalkInDialog", () => {
  beforeEach(() => {
    actions.startWalkInSessionAction.mockReset();
    actions.startWalkInSessionAction.mockResolvedValue({ ok: true, message: "Session started." });
  });

  it("starts Pool sessions without asking for duration or repeating the station rate", () => {
    render(
      <StartWalkInDialog
        tableId="pool_1"
        tableNumber="Pool"
        gameType="POOL"
        open
        onOpenChange={() => undefined}
      />
    );

    expect(screen.queryByLabelText("Duration")).not.toBeInTheDocument();
    expect(screen.queryByText(/Rate:|₹180\.00/)).not.toBeInTheDocument();
  });

  it("does not ask for duration for snooker or PS5 sessions", () => {
    const snooker = render(<StartWalkInDialog tableId="s1" tableNumber="Snooker 1" gameType="SNOOKER" open onOpenChange={() => undefined} />);
    expect(screen.queryByLabelText("Duration")).not.toBeInTheDocument();
    snooker.unmount();

    render(<StartWalkInDialog tableId="ps5_1" tableNumber="PS5 1" gameType="PS5" open onOpenChange={() => undefined} />);
    expect(screen.queryByLabelText("Duration")).not.toBeInTheDocument();
  });

  it("shows PS5 member choices without duplicating the rate shown on the station card", async () => {
    const user = userEvent.setup();

    render(<StartWalkInDialog tableId="ps5_1" tableNumber="PS5 1" gameType="PS5" open onOpenChange={() => undefined} />);

    await user.selectOptions(screen.getByLabelText("Members"), "4");

    expect(screen.getByLabelText("Members")).toHaveValue("4");
    expect(screen.queryByText(/rate:|₹250\.00/i)).not.toBeInTheDocument();
  });

  it("collects both player names for a Pool session", async () => {
    const user = userEvent.setup();

    render(<StartWalkInDialog tableId="pool_1" tableNumber="Pool 1" gameType="POOL" open onOpenChange={() => undefined} />);

    await user.type(screen.getByLabelText("Player 1 (optional)"), "Ajinkya");
    await user.type(screen.getByLabelText("Player 2 (optional)"), "Rahul");
    await user.click(screen.getByRole("button", { name: "Start session" }));

    expect(actions.startWalkInSessionAction).toHaveBeenCalledWith(expect.objectContaining({
      playerOneName: "Ajinkya",
      playerTwoName: "Rahul"
    }));
  });
});

describe("CloseFrameDialog", () => {
  beforeEach(() => {
    actions.closeFrameAction.mockReset();
    actions.closeFrameAction.mockResolvedValue({ ok: true, message: "Frame closed. New frame started." });
  });

  const props = {
    sessionId: "session_1",
    tableNumber: "Pool 1",
    players: [
      { id: "p1", name: "Ajinkya", position: 1 },
      { id: "p2", name: "Rahul", position: 2 }
    ],
    currentBillTotal: 540,
    playerTotals: [
      { playerId: "p1", name: "Ajinkya", lostFrames: 1, dueAmount: 300 },
      { playerId: "p2", name: "Rahul", lostFrames: 0, dueAmount: 0 }
    ],
    open: true,
    onOpenChange: () => undefined
  };

  it("offers only registered players and starts the next frame", async () => {
    const user = userEvent.setup();

    render(<CloseFrameDialog {...props} />);

    expect(screen.getByText("Ajinkya")).toBeInTheDocument();
    expect(screen.getByText("Rahul")).toBeInTheDocument();
    expect(screen.queryByText("Unregistered player")).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("Rahul"));
    await user.click(screen.getByRole("button", { name: "Start next frame" }));

    expect(actions.closeFrameAction).toHaveBeenCalledWith({
      sessionId: "session_1",
      loserPlayerId: "p2",
      continueSession: true,
      applyFoodDiscount: false
    });
  });

  it("can end the match after selecting the losing player", async () => {
    const user = userEvent.setup();

    render(<CloseFrameDialog {...props} />);

    await user.click(screen.getByLabelText("Ajinkya"));
    await user.click(screen.getByRole("button", { name: "End match" }));

    expect(actions.closeFrameAction).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session_1",
      loserPlayerId: "p1",
      continueSession: false
    }));
  });
});

describe("StartCounterBillDialog", () => {
  beforeEach(() => {
    actions.startCounterBillAction.mockReset();
    actions.startCounterBillAction.mockResolvedValue({ ok: true, message: "Counter bill started." });
  });

  it("submits the bill when the Start bill button is clicked", async () => {
    const user = userEvent.setup();

    render(<StartCounterBillDialog />);
    await user.click(screen.getByRole("button", { name: "Start counter bill" }));
    const labelInput = screen.getByLabelText("Bill label");
    await user.type(labelInput, "Food parcel");
    await user.click(screen.getByRole("button", { name: "Start bill" }));

    expect(actions.startCounterBillAction).toHaveBeenCalledWith({ label: "Food parcel" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Start bill" })).not.toBeInTheDocument());
  });

  it("submits an empty label when the Start bill button is clicked", async () => {
    const user = userEvent.setup();

    render(<StartCounterBillDialog />);
    await user.click(screen.getByRole("button", { name: "Start counter bill" }));
    await user.click(screen.getByRole("button", { name: "Start bill" }));

    expect(actions.startCounterBillAction).toHaveBeenCalledWith({ label: "" });
  });

  it("closes when the Cancel button is clicked", async () => {
    const user = userEvent.setup();

    render(<StartCounterBillDialog />);
    await user.click(screen.getByRole("button", { name: "Start counter bill" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
