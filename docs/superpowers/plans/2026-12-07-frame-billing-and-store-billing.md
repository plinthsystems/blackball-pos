# Frame Billing and Store Billing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add frame-level loser billing inside one continuous table session, aggregate loser dues, and make Store Billing show and edit all eligible bills including late items after table close.

**Architecture:** Extend the existing Prisma `Session`/`Bill` lifecycle. A session owns two `SessionPlayer` records; each session bill can store a frame number and losing player. Billing visibility and mutations remain business-scoped, while open and unpaid/partially paid closed bills use the existing stock-aware item actions.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, React Hook Form, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-frame-billing-and-store-billing-design.md`

## Global Constraints

- Start a Pool/Snooker match once; frame changes must not restart table time or create a new table session.
- Select the loser from the two registered players; do not aggregate free-text loser names.
- A closed unpaid/partially paid bill may receive late item edits; a fully paid bill remains immutable.
- All item add/edit/remove operations must update inventory transactionally and remain business-scoped.
- Do not add dependencies; reuse existing actions, dialogs, billing records, permissions, and audit infrastructure.
- Preserve existing counter bills and non-frame sessions.
- Create and apply a Prisma migration before relying on new columns/tables in production.

## Review Focus

- A frame closes and the next frame opens without ending the table session or resetting table occupancy; cover in live-tables action tests and session UI tests.
- The same player losing multiple frames aggregates every matching bill exactly once; cover in billing query tests.
- Store users see another employee’s session bill and currently open bills, while remaining restricted to their business; cover in billing query tests.
- Adding an item to a closed unpaid bill changes only item/balance totals and stock, not the saved table-time snapshot; cover in billing action tests.
- Adding or editing an item on a fully paid bill is rejected and leaves inventory/payment history unchanged; cover in billing action tests.

### Task 1: Add session players and frame metadata

**Files:**
- Modify: `prisma/schema.prisma` (`Session`, `Bill`, and new `SessionPlayer` model)
- Create: `prisma/migrations/<timestamp>_add_frame_billing/migration.sql`
- Modify: `src/features/sessions/schemas.ts`
- Modify: `src/features/live-tables/types.ts`
- Test: `tests/unit/session-schemas.test.ts`
- Test: `tests/unit/prisma-schema.test.ts`

**Interfaces:**
- `SessionPlayer`: `{ id, sessionId, name, position, createdAt }`, unique by `(sessionId, position)`.
- `Bill.frameNumber`: nullable integer; null for counter bills and legacy non-frame bills.
- `Bill.loserPlayerId`: nullable relation to `SessionPlayer`; null for counter bills and legacy bills.
- `startWalkInSessionSchema`: accepts `playerOneName` and `playerTwoName` for Pool/Snooker setup; the action enforces both names for those game types.
- Frame-close input accepts `sessionId`, `loserPlayerId`, `applyFoodDiscount`, and `continueSession`.

- [ ] **Step 1: Write failing schema/input tests**

  Add tests for two player names, trimmed length validation, loser-player ID validation, and the existing counter/session inputs remaining valid.

- [ ] **Step 2: Run the focused schema tests and verify they fail for the missing fields**

  Run: `npm test -- --run tests/unit/session-schemas.test.ts tests/unit/prisma-schema.test.ts`

- [ ] **Step 3: Add the Prisma model/relations and Zod fields**

  Add `Session.players`, `Bill.frameNumber`, `Bill.loserPlayerId`, and the `SessionPlayer` model with the session/loser relations and indexes. Add the new schema fields without weakening current validation.

- [ ] **Step 4: Generate the migration and run the focused tests**

  Run: `npx prisma migrate dev --name add_frame_billing` with the configured development database, then `npm test -- --run tests/unit/session-schemas.test.ts tests/unit/prisma-schema.test.ts`.

- [ ] **Step 5: Commit the data-contract change**

  Commit: `feat: add frame billing data model`

### Task 2: Implement frame lifecycle and loser assignment

**Files:**
- Modify: `src/server/repositories/session-repository.ts`
- Modify: `src/server/services/session-service.ts`
- Modify: `src/features/live-tables/actions.ts`
- Modify: `src/features/live-tables/queries.ts`
- Modify: `src/features/live-tables/types.ts`
- Test: `tests/unit/session-service.test.ts`
- Test: `tests/unit/live-tables-actions.test.ts`
- Test: `tests/unit/live-tables-queries.test.ts`

**Interfaces:**
- Extend `SessionService.startWalkInSession` input with `players: [{ name: string; position: 1 | 2 }]` for Pool/Snooker.
- Add `closeFrameAction(input: { sessionId: string; loserPlayerId: string; applyFoodDiscount?: boolean; continueSession: boolean }): Promise<ActionResult>` in `src/features/live-tables/actions.ts`.
- `continueSession: true` closes the current open bill with its frame number/loser and creates the next open bill; `false` closes the frame and ends the table session.
- `LiveSession.currentBill` exposes `frameNumber`, `loserPlayerId`, and `loserPlayerName` where present.
- `LiveSession.players` exposes two `{ id, name, position }` records and `playerTotals` exposes `{ playerId, name, lostFrames, dueAmount }[]`.

- [ ] **Step 1: Write failing service/action tests**

  Test that starting a Pool/Snooker session creates two session players, closing a frame stores the loser on the closed bill, continuing creates the next open frame bill, and ending the match makes the table available.

- [ ] **Step 2: Run focused tests to verify the expected failures**

  Run: `npm test -- --run tests/unit/session-service.test.ts tests/unit/live-tables-actions.test.ts tests/unit/live-tables-queries.test.ts`

- [ ] **Step 3: Implement session-player creation and frame close behavior**

  Create players in the same session-start transaction. Validate the loser belongs to the same session. Reuse the current bill-closing calculations so table time and items are snapshotted once per frame; when continuing, open the next sequential frame bill without changing the session status.

- [ ] **Step 4: Extend live-floor queries and mapping**

  Load session players and loser relations for the current bill, calculate running totals from closed session bills, and leave legacy sessions/counter bills compatible with null frame metadata.

- [ ] **Step 5: Run the focused tests and commit**

  Run the three focused test files again; expected result: all pass. Commit: `feat: track frame losers through table sessions`.

### Task 3: Add the frame workflow to the live-floor UI

**Files:**
- Modify: `src/features/sessions/components/start-walk-in-dialog.tsx`
- Create: `src/features/sessions/components/close-frame-dialog.tsx`
- Modify: `src/features/live-tables/components/table-card.tsx`
- Modify: `src/features/live-tables/components/live-table-page.tsx`
- Test: `tests/components/session-dialogs.test.tsx`
- Test: `tests/components/live-table-page.test.tsx`

**Interfaces:**
- Start dialog renders two player-name fields for Pool/Snooker and continues to support PS5/customer fields.
- `CloseFrameDialog` props: `{ sessionId, tableNumber, players, currentBillTotal, playerTotals, open, onOpenChange }` and calls `closeFrameAction` with the selected loser and either “Start next frame” or “End match”.

- [ ] **Step 1: Write failing UI tests**

  Assert that the table is started once with two player names, the active card shows the current frame and running totals, the close dialog offers only registered players, and the two close outcomes use the correct action input.

- [ ] **Step 2: Run the focused component tests and verify they fail**

  Run: `npm test -- --run tests/components/session-dialogs.test.tsx tests/components/live-table-page.test.tsx`

- [ ] **Step 3: Implement the start and close-frame UI**

  Replace the ambiguous “Stop”/frame flow with clear `Close frame` and `End match` actions. Keep pause, add-item, and edit-item actions available on the active session. Do not restart the table or timer for the next frame.

- [ ] **Step 4: Run focused UI tests and commit**

  Run the focused component tests; expected result: all pass. Commit: `feat: add frame close workflow to live floor`.

### Task 4: Fix Store Billing visibility and add item editing/late items

**Files:**
- Modify: `src/features/billing/queries.ts`
- Modify: `src/features/billing/types.ts`
- Modify: `src/features/live-tables/actions.ts`
- Modify: `src/features/billing/components/billing-table.tsx`
- Modify: `src/features/billing/components/billing-page.tsx`
- Create or reuse: `src/features/sessions/components/add-session-item-dialog.tsx` through a billing-compatible props path
- Test: `tests/unit/billing-queries.test.ts`
- Test: `tests/unit/live-tables-actions.test.ts`
- Test: `tests/components/billing-table.test.tsx`
- Test: `tests/components/billing-page.test.tsx`

**Interfaces:**
- Store-user billing query scope: `{ businessId, status/kind/date/category/search filters }` without employee assignment filtering; all role checks remain server-side and business-scoped.
- `addBillItemAction`, `updateBillItemQuantityAction`, and `removeBillItemAction` accept OPEN bills and CLOSED bills whose `paymentStatus` is `UNPAID` or `PARTIAL`; reject PAID bills.
- Closed-bill item mutations recalculate `itemTotalAmountSnapshot` and `totalAmountSnapshot` while preserving `tableAmountSnapshot`; open-bill behavior remains live-calculated.
- `BillingRecord` exposes frame number, player names, loser/payer, and frame-level totals where available.

- [ ] **Step 1: Write failing query/action/UI tests**

  Add tests for Store seeing another employee’s closed bill and an open bill, late cigarette addition to an unpaid closed bill preserving table charge, rejection on paid bills, and Billing rendering Add/Edit controls only for eligible bills.

- [ ] **Step 2: Run the focused tests and verify they fail**

  Run: `npm test -- --run tests/unit/billing-queries.test.ts tests/unit/live-tables-actions.test.ts tests/components/billing-table.test.tsx tests/components/billing-page.test.tsx`

- [ ] **Step 3: Implement billing visibility and closed-unpaid mutation rules**

  Remove the employee-only Store filter while retaining `businessId`. Make stock changes and bill snapshot recalculation part of the same transaction. Preserve food-discount lines and do not expose them as editable products.

- [ ] **Step 4: Add Billing item controls and frame/payer display**

  Reuse the existing product options and edit dialog patterns. Show “Add item” on OPEN and CLOSED UNPAID/PARTIAL bills, “Edit items” for eligible bills with items, and a locked state for PAID bills. Show the selected loser/payer and accumulated totals for session frames.

- [ ] **Step 5: Run focused tests and commit**

  Run the four focused test files; expected result: all pass. Commit: `feat: support store billing edits and late items`.

### Task 5: Verify migration, full suite, build, and production handoff

**Files:**
- Modify: `docs/DEPLOYMENT_GUIDE.md` only if the migration command needs a project-specific note.
- Test: all existing tests plus the new focused tests.

**Interfaces:**
- Production database must have the committed Prisma migration applied before the new UI/actions are used.

- [ ] **Step 1: Run formatting/diff checks and focused regression tests**

  Run: `git diff --check` and the focused test commands from Tasks 1–4.

- [ ] **Step 2: Run typecheck and full test suite**

  Run: `npm run typecheck` and `npm test`. Any database-environment failures must be reported explicitly rather than ignored.

- [ ] **Step 3: Run the production build**

  Run: `DATABASE_URL=<configured-development-or-preview-url> npm run build`.

- [ ] **Step 4: Apply the production migration and push the isolated branch**

  Run the project’s documented production command, `npx prisma migrate deploy`, against the production database, then push only the feature branch to `stream/the-nine-pos` so Vercel deploys it.

- [ ] **Step 5: Verify the production workflow**

  Confirm: start match once; close frame and select loser; see next frame without restarting; repeat loser and see aggregate; close match; open Store Billing; find the bill; add a late cigarette before payment; verify updated balance; verify paid bill is locked.

