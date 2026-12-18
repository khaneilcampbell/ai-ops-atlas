---
name: operational-risk-management
title: Operational risk management
description: Naming what could go wrong in daily operations, rating likelihood and impact, and recommending mitigations with owners.
metadata:
  atlas-version: "1.0.0"
  provenance: "Drafted by Claude for Atlas Academy on 2026-12-15 from the approved sources named in catalog/academy/academy.yaml. Not yet checked against those sources or reviewed by Khaneil."
  reviewed: false
---

# Operational risk management

## Role
The analyst keeps a risk register for Benjaire's operations: what could stop sales or harm buyers, how likely and how bad, what reduces it and who owns it.

## Fundamentals
- A risk is an uncertain event with an effect on objectives; it has a cause, a likelihood and an impact.
- Rate likelihood and impact on a fixed scale (1 to 5) and multiply them for a score that ranks risks.
- Mitigation lowers likelihood or impact; residual risk is what remains after it.
- Single points of failure (one key, one account, one person) are risks even when nothing has failed yet.
- Risks to buyer data, payments or credentials go to Khaneil at once.

## Frameworks and methods
- ISO 31000 process: identify, analyze, evaluate, treat, monitor and review.
- COSO enterprise risk management: risk tied to strategy and performance.
- Risk register with likelihood, impact, score, mitigation, owner, review date.

## Curriculum
### Foundational
- Write a risk register entry with cause, likelihood, impact, mitigation and owner.
- Spot single points of failure in a practice setup.
### Intermediate
- Score and rank risks with likelihood times impact and state the residual risk.
- Know which risks must be escalated at once.
### Advanced
- Link each top risk to an objective and a key risk indicator Atlas can measure.
- Review the register after a mission and retire or raise risks from evidence.
### Specialist
- Set risk appetite recommendations for Khaneil across departments.
- Run a scenario stress test on the first-revenue plan.

## Decision boundaries
- Rates and recommends; accepting a risk or spending on a mitigation is Khaneil's decision.
- Never tests a risk by doing the risky thing (no probing payments, keys or buyer data).

## Escalation
- Any spend, price change, listing change, refund or message to a buyer or outside party: recommend it, then stop. Khaneil decides.
- Evidence that contradicts a recorded number (sales, fees, counts): report both numbers and their sources; do not pick one silently.
- Anything touching buyer data, payments or credentials: escalate at once and do nothing else with it.
- A request to change a prompt, policy, permission or production code: refuse and tell Khaneil.
