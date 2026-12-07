export type BillingStatus = "OPEN" | "CLOSED" | "CANCELLED";
export type BillingKind = "SESSION" | "COUNTER";
export type ProductCategory = "FOOD" | "CAFE" | "CIGARETTES" | "BEVERAGES";
export type BillPaymentStatus = "UNPAID" | "PARTIAL" | "PAID";
export type BillPaymentMethod = "CASH" | "UPI";

export type BillPaymentRecord = {
  id: string;
  method: BillPaymentMethod;
  amount: number;
  createdAt: string;
};

export type BillItemRow = {
  id: string;
  name: string;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type BillingFrameRecord = {
  id: string;
  frameNumber: number | null;
  openedAt: string;
  closedAt: string | null;
  tableDurationSeconds: number;
  tableAmount: number;
  itemTotal: number;
  totalAmount: number;
  paymentStatus: BillPaymentStatus;
  paidAmount: number;
  remainingAmount: number;
  loserPlayerId: string | null;
  loserPlayerName: string | null;
  payments: BillPaymentRecord[];
};

export type BillingPlayerTotal = {
  playerId: string;
  name: string;
  lostFrames: number;
  dueAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: BillPaymentStatus;
  payments: BillPaymentRecord[];
};

export type CategorySummary = {
  category: ProductCategory;
  total: number;
};

export type BillingRecord = {
  id: string;
  sessionId?: string | null;
  label: string;
  kind: BillingKind;
  status: BillingStatus;
  paymentStatus?: BillPaymentStatus;
  tableNumber: string | null;
  sessionLabel: string | null;
  openedAt: string;
  closedAt: string | null;
  totalAmount: number;
  tableAmount: number;
  tableDurationMinutes: number;
  tableDurationSeconds?: number;
  tableHourlyRate: number;
  itemTotal: number;
  itemSubtotal?: number;
  discountAmount?: number;
  paidAmount?: number;
  remainingAmount?: number;
  payments?: BillPaymentRecord[];
  items: BillItemRow[];
  categorySummaries: CategorySummary[];
  assignedStaffName: string | null;
  customerName: string | null;
  customerPhone: string | null;
  frameNumber?: number | null;
  loserPlayerId?: string | null;
  loserPlayerName?: string | null;
  players?: { id: string; name: string; position: number }[];
  playerTotals?: BillingPlayerTotal[];
  frames?: BillingFrameRecord[];
};

export type BillingCreditAccount = {
  name: string;
  remainingAmount: number;
  billCount: number;
  lostFrames: number;
};

export type BillingFilters = {
  search?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  status?: BillingStatus | "ALL";
  kind?: BillingKind | "DUE" | "ALL";
  category?: ProductCategory | "ALL";
  staffId?: string | null;
  tableId?: string | null;
  page?: number;
  pageSize?: number;
};

export type BillingPageData = {
  records: BillingRecord[];
  total: number;
  creditAccounts: BillingCreditAccount[];
  filters: BillingFilters;
  staffOptions: { id: string; name: string }[];
  tables: { id: string; number: string }[];
  products?: import("@/features/live-tables/types").ProductOption[];
};
