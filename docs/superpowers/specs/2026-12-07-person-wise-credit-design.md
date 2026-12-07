# Person-wise Due Balance Design

## Intent

Show how much each named person still owes across unpaid and partially-paid bills. Names are the account key for this first version; phone numbers are optional and are not required for matching.

## Goals

- Derive balances from existing closed bills, loser/player allocations, and recorded payments.
- Show a compact person-wise due summary on the Billing page.
- Let staff open the matching due bills for a person and use the existing payment controls.
- Keep unnamed balances visible as `Unassigned` instead of hiding them.

## Non-goals

- No separate credit-account or manual-adjustment ledger in this iteration.
- No phone-number requirement or automatic merging of similar names.
- No changes to payment methods or existing bill payment behavior.

## Approaches

1. Add a new credit-account table and ledger. This gives long-term account history, but adds migration, identity, and reconciliation complexity before the store has a stable naming workflow.
2. Derive the due summary from existing bills and payments. This keeps the balance authoritative, avoids duplicate financial data, and fits the current frame-level player payment implementation. **Chosen.**
3. Show only a filtered list of due bills. This already exists through the `Due` filter but does not answer the person-wise balance question.

## Design

`getBillingPageData` will aggregate the currently loaded billing records into named due accounts. Frame-session player totals are preferred because they already represent the selected loser’s responsibility. Regular customer bills fall back to the session customer name; bills without a name are grouped under `Unassigned`.

The Billing page will render a `Due by person` summary. Each account shows the remaining amount and number of due bills, with a link to the existing billing list filtered by the person name and `Due` status. Existing bill detail payment panels remain the source of truth for recording cash/UPI payments.

## Constraints

- Use the existing `BillingRecord` and `BillingFilters` types.
- Keep player names optional; blank names must not block session start.
- Preserve current frame-level and bill-level payment allocation behavior.
