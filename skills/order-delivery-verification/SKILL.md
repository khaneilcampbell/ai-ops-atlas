---
name: order-delivery-verification
description: Checks that every paid order received its download and that each follow-up email went out exactly once. Use after checkouts, daily for the shop, or when a client says a download never arrived.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# Order delivery verification

## Purpose
A paid customer must always get what they bought, and never get the same follow-up twice. This check
finds the orders where that went wrong, from the shop's own records.

## Inputs
- `orders`: each with a reference, whether payment is confirmed, and its source record.
- `deliveries`: download deliveries recorded for those orders, with their record.
- `followups`: follow-up emails recorded per order (day 2 and day 12), with counts.

## Method
1. For each order, take paid and delivered only from records; a missing record means false.
2. Status: `not_paid` when payment isn't confirmed; else `missing_delivery` when nothing was delivered;
   else `duplicate_followup` when a follow-up went out more than once; else `ok`.
3. Count the checked orders and the problems (`missing_delivery` and `duplicate_followup`).
4. Refer to orders by their reference only, never by the buyer's name or email.

## Quality requirements
- Status follows the rule above for every order.
- A delivered order names the record that shows it.
- Counts match the list, and no order reference is an email address.

## Deliverable
```json
{ "orders": [{ "order_ref": "", "paid": true, "delivered": true, "delivery_source": "",
    "followups": { "day2": 1, "day12": 0 }, "status": "ok" }],
  "summary": { "checked": 0, "problems": 0 } }
```

## Failure handling
If the delivery records can't be read, mark every paid order `missing_delivery` with an empty
`delivery_source` and say so in a note to the owner; never assume delivery happened.

## Safety restrictions
- Read-only: never resend downloads, email buyers or issue refunds; report problems for the owner.
- No buyer names, emails or addresses in the output, only order references.
- A missing record counts as not delivered, never as delivered.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`order-delivery-verification`).
