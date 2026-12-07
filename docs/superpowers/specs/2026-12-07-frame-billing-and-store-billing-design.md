# Frame Billing and Store Billing Design

## Intent

Remove the paper-based loser tracking process and make Store Billing reliable enough for floor operations. A table match starts once, each completed frame becomes a bill segment, and the selected loser is responsible for that frame. Repeated losses accumulate against the same player during the match.

## Goals

- Start one Pool/Snooker match with two named players.
- Close a frame without stopping or restarting the table session.
- Select the loser from the two registered players at frame close.
- Continue directly into the next frame on the same table.
- Show per-player lost-frame counts and accumulated dues for the match.
- Allow the match to end by closing the final frame and stopping the table session.
- Make Store Billing show all bills for the store, not only bills assigned to the logged-in employee.
- Show open bills in Billing and allow Store staff to add items, change quantities, and remove items on open bills with stock-safe transactions.
- Allow a late item to be added to the same recently closed bill when the customer orders something after the table is closed but before payment.
- Preserve closed/paid receipts as immutable records; corrections must not silently rewrite payment history.

## Non-goals

- Tournament brackets, player rankings, or long-term player profiles.
- Automatic winner detection; the operator records the loser.
- Restarting table time for every frame.
- Editing closed or paid bills directly in the first version.

## Current constraints and findings

- `Session` already represents continuous table play.
- `Bill` already represents a session segment, and `closeBillAndContinueSessionAction` closes the current bill and opens the next bill without ending the session.
- `BillItem` already supports quantity updates and removal with inventory restoration; the existing UI exposes this on Live Floor only.
- Store Billing currently filters Store users to closed counter bills and session bills assigned to the current employee, which can hide bills created by another login or bills still open.

## Chosen approach

Extend the existing Session/Bill model rather than introducing a separate match engine. Add a small `SessionPlayer` record for the two players and link each session bill to the losing player. Frame number and loser are stored on the bill, so existing receipts, item lines, table-time snapshots, and payments remain the source of truth.

At match start, the operator enters Player 1 and Player 2. The table card shows the current frame and a running summary. `Close Frame` opens a dialog with the frame amount, the two player choices, and two outcomes: close the frame and start the next one, or close the frame and end the match. The next frame bill opens immediately; the table session and table occupancy continue.

At match end, the UI groups closed frame bills by loser and displays each player’s lost-frame count and total due. A player payment can be recorded as one amount and allocated across that player’s unpaid frame bills oldest-first, while each bill remains individually traceable.

## Billing behavior

- Store users query all store bills across OPEN and CLOSED states, subject to the existing business boundary.
- Billing rows show frame number, players, loser/payer, bill state, and payment state where available.
- Open bills have Add items and Edit items controls using the existing stock-aware actions.
- Closed unpaid or partially paid bills have a controlled Add item/Edit items flow for late orders. The saved table-time charge remains unchanged; item totals, bill total, remaining balance, and inventory are recalculated transactionally.
- Fully paid bills remain immutable. A late order after payment requires a separate counter bill or a future correction/adjustment flow.
- Item edits revalidate both `/billing` and `/live-tables` and preserve stock increments/decrements transactionally.
- Loser selection and bill edits should be audit-loggable where the existing audit infrastructure permits.

## Approaches considered

1. Extend existing Session/Bill records — chosen because it matches the current close-and-continue behavior, minimizes migration scope, and keeps receipts/payment history compatible.
2. Add a separate Match and Frame subsystem — better for future scoreboards and player history, but duplicates the current bill/session lifecycle and adds unnecessary complexity for this operational need.
3. Store loser names as free-text notes — rejected because names can vary by spelling and cannot safely aggregate dues.

## Builder decisions left

- Use two required named players for Pool/Snooker; retain the current customer/phone fields as optional context.
- Use the existing bill segment opening time as the start of each frame’s table-charge segment.
- Treat loser selection as payer responsibility, but allow payment at match end through the aggregated payer summary.
- Allow direct item edits on OPEN bills and CLOSED bills that are not fully paid; protect PAID bills from direct mutation.
