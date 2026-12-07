export type DomainErrorCode =
  | "TABLE_NOT_AVAILABLE"
  | "SESSION_NOT_ACTIVE"
  | "SESSION_NOT_PAUSED"
  | "EXTENSION_CONFLICT"
  | "OVERLAPPING_SESSION"
  | "PRICING_NOT_FOUND"
  | "INVALID_STATUS_TRANSITION"
  | "UNAUTHORIZED"
  | "PASSWORD_CHANGE_REQUIRED"
  | "BILL_NOT_FOUND"
  | "BILL_NOT_DUE"
  | "INVALID_PAYMENT"
  | "PAYMENT_EXCEEDS_BALANCE"
  | "INSUFFICIENT_STOCK"
  | "PLAYER_NOT_IN_SESSION"
  | "PLAYERS_REQUIRED";

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
    public readonly metadata: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "DomainError";
  }
}
