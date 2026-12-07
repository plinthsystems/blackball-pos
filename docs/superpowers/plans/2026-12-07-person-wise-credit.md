# Person-wise Due Balance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a name-based due summary to Billing without introducing a second financial ledger.

**Architecture:** Aggregate unpaid balances from the existing `BillingRecord` data returned by billing queries. Add a small summary component that links each person to the existing `Due` billing view, where the current payment panels remain available.

**Tech Stack:** Next.js App Router, React, TypeScript, Prisma query layer, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-person-wise-credit-design.md`

## Global Constraints

- Names are the person key; phone numbers are optional.
- Existing payment allocation remains authoritative.
- Unnamed balances are shown as `Unassigned`.
- No new database migration is needed.

## Review Focus

- A frame session must not double-count player balances as a session balance.
- Fully paid player totals must not appear in the due summary.
- A normal customer bill without player totals must still be attributed by customer name.
- Unnamed due records must remain visible under `Unassigned`.
- Clicking a person must preserve the existing billing route and payment workflow.

### Task 1: Billing credit aggregation

**Files:**
- Modify: `src/features/billing/types.ts`
- Modify: `src/features/billing/queries.ts`
- Test: `tests/unit/billing-queries.test.ts`

**Interfaces:**
- Produces `BillingCreditAccount[]` on `BillingPageData`.

- [ ] Add a failing unit test proving named player balances and fallback customer balances aggregate by name.
- [ ] Run the focused billing query test and verify it fails because `creditAccounts` does not exist.
- [ ] Implement `buildBillingCreditAccounts(records)` and return the summary from `getBillingPageData`.
- [ ] Run the focused billing query test and verify it passes.

### Task 2: Billing credit summary UI

**Files:**
- Create: `src/features/billing/components/billing-credit-summary.tsx`
- Modify: `src/features/billing/components/billing-page.tsx`
- Test: `tests/components/billing-page.test.tsx`

**Interfaces:**
- Consumes `BillingCreditAccount[]` from `BillingPageData`.
- Produces links to `/billing?kind=DUE&q=<person>`.

- [ ] Add a failing component test for `Due by person`, amount, and person link.
- [ ] Run the focused component test and verify it fails because the summary is not rendered.
- [ ] Implement the summary component and render it above the bills list when accounts exist.
- [ ] Run the focused component test and verify it passes.

### Task 3: Search and verification

**Files:**
- Modify: `src/features/billing/queries.ts`
- Test: `tests/unit/billing-queries.test.ts`

- [ ] Add a failing search test proving a loser/player name finds the relevant bill.
- [ ] Run the focused query test and verify it fails.
- [ ] Add loser-player name to the billing search OR clause.
- [ ] Run focused tests, typecheck, build, and `git diff --check`.
- [ ] Commit the implementation locally.
