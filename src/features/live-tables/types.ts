export type LiveTableStatus = "AVAILABLE" | "RESERVED" | "OCCUPIED" | "CLEANING" | "MAINTENANCE" | "BLOCKED";
export type LiveTableGameType = "POOL" | "SNOOKER" | "PS5";
export type LiveSessionStatus = "ACTIVE" | "PAUSED" | "COMPLETED" | "CANCELLED";
export type ProductCategory = "FOOD" | "CAFE" | "CIGARETTES" | "BEVERAGES";

export type ProductOption = {
  id: string;
  name: string;
  category: ProductCategory;
  priceAmount: number;
  trackInventory: boolean;
  stockOnHand: number;
  stockUnit: string;
  unitsPerPack: number;
};

export type LiveBillSummary = {
  tableAmount: number;
  categoryTotals: Record<"FOOD" | "CIGARETTES" | "BEVERAGES", number>;
  discountAmount?: number;
  itemSubtotal?: number;
  itemTotal: number;
  grandTotal: number;
};

export type LiveSessionSummary = LiveBillSummary & {
  tableDurationSeconds: number;
};

export type BillLineItem = {
  id: string;
  name: string;
  category: ProductCategory;
  quantity: number;
  unitPriceAmount: number;
  lineTotalAmount: number;
};

export type SessionPlayerSummary = {
  id: string;
  name: string;
  position: number;
};

export type SessionPlayerTotal = {
  playerId: string;
  name: string;
  lostFrames: number;
  dueAmount: number;
};

export type LiveBillData = {
  id: string;
  label: string;
  openedAt: string;
  closedAt: string | null;
  frameNumber?: number | null;
  loserPlayerId?: string | null;
  loserPlayerName?: string | null;
  summary: LiveBillSummary;
  items: BillLineItem[];
};

export type LiveTableCardData = {
  id: string;
  number: string;
  gameType: LiveTableGameType;
  status: LiveTableStatus;
  hourlyRate: number;
  ps5MemberRates?: Record<1 | 2 | 3 | 4, number>;
  currentSession: null | {
    id: string;
    status: LiveSessionStatus;
    customerName: string | null;
    startedAt: string;
    plannedEndAt: string;
    elapsedSeconds: number;
    ps5MemberCount: number | null;
    hourlyRateSnapshot: number;
    billEstimate: number;
    billSummary: LiveBillSummary;
    sessionSummary?: LiveSessionSummary;
    currentBill: LiveBillData | null;
    players?: SessionPlayerSummary[];
    playerTotals?: SessionPlayerTotal[];
    currentFrameNumber?: number | null;
    assignedStaffName: string | null;
  };
  recentBill: LiveBillData | null;
  upcomingBooking?: null | {
    startsAt: string;
    endsAt: string;
    status: "PENDING" | "CONFIRMED" | "CHECKED_IN";
    customerName: string | null;
  };
};

export type CounterBillData = LiveBillData & {
  label: string;
};
