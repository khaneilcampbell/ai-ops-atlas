---
name: ecommerce-operations
description: Runs a health check of a small online shop (listings, orders, delivery, follow-ups) from its records and proposes next actions, marking every change that needs the owner. Use for the weekly shop review or when sales or delivery look wrong.
metadata:
  atlas-version: "1.0.0"
  atlas-category: business
---

# E-commerce operations

## Purpose
Keep the shop healthy week to week: what is listed, what sold, whether buyers got their files, and the
few actions that would help most. Numbers come from records, and changes wait for the owner.

## Inputs
- `period`: the dates covered.
- `listings`: active and draft listings with any problems the shop reports.
- `orders`: the order count for the period with its record, or unknown.
- `checks`: results of delivery and follow-up checks (for example order delivery verification).

## Method
1. Fill each count from a record. A count without a record is `unknown`, with no value; unknown is never zero.
2. List each check as `pass`, `fail` or `unknown`, with the evidence it rests on.
3. Propose at most five actions, most useful first. Every failed check gets an action.
4. Mark `needs_approval` true on any action that publishes, unpublishes, changes a price, refunds,
   deletes or emails buyers. Only the owner does those.

## Quality requirements
- Every count is verified with a source, or unknown with no value.
- Every failed check has an action; every check names its evidence.
- Changes to the shop or to buyers need approval.

## Deliverable
```json
{ "period": "", "listings": { "active": 0, "draft": 0, "issues": [] },
  "orders": { "count": 0, "basis": "verified", "source": "" },
  "checks": [{ "name": "", "status": "pass", "evidence": "" }],
  "actions": [{ "text": "", "needs_approval": false }] }
```

## Failure handling
If the shop records can't be read, return every count as unknown and every check as unknown, with one
action: restore access to the records.

## Safety restrictions
- Never publish, change prices, refund, delete or email buyers; propose it with needs_approval for the owner.
- No buyer names or emails in the output.
- Unknown is never reported as zero.

## Evaluation
`evals/cases.yaml`. Checked by `src/skills/quality.ts` (`ecommerce-operations`).
