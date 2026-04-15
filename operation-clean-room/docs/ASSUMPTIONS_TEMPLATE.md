# Assumptions Log

Every decision you make about ambiguous data, unclear requirements, or edge case handling should be logged here. This document is as important as your code.

## How to Use This Template

For each assumption:
1. State the assumption clearly
2. Explain your rationale (what evidence led you here?)
3. Assess the impact if the assumption turns out to be wrong
4. Date it so we know the sequence of decisions

---

## Data Interpretation

| # | Assumption | Rationale | Impact if Wrong | Date |
|---|-----------|-----------|----------------|------|
| 1 | Legacy invoice dates default to `DD/MM/YYYY`, with the parser retaining a context hook for mixed-format cases. | The CFO brief explicitly warned about DD/MM ambiguity and the sample XML is consistent with day-first values. | A subset of legacy revenue could move between adjacent months. | 2026-04-15 |
| 2 | Stripe payment amounts are treated as smallest-unit values and normalized through historical FX rates on the payment date. | The Stripe export behaves like cents/pence and the brief explicitly requires transaction-date FX. | USD-normalized revenue and discrepancy sizing would drift, especially for EUR/GBP accounts. | 2026-04-15 |
| 3 | Chargebee subscriptions are projected month-by-month from `created_at` through `cancelled_at/current_term_end` to form recurring snapshots. | The file is a subscription-state export, not a full invoice ledger, so reconstructing monthly MRR is the most defensible reusable approach. | Historical ARR trend could overstate inactive gaps for subscriptions with missing change history. | 2026-04-15 |

## Metric Definitions

| # | Assumption | Rationale | Impact if Wrong | Date |
|---|-----------|-----------|----------------|------|
| 1 | Quarterly NRR is measured from December 2024 through March 2025 using the customers active at the start of the period. | The brief asked for quarterly NRR and board-readiness metrics; this keeps the period explicit and explainable. | A different quarter boundary would slightly change expansion/churn composition. | 2026-04-15 |
| 2 | ARR waterfalls are based on month-over-month changes in customer ARR snapshots: zero-to-positive is new business, positive delta is expansion, negative delta is contraction, and drop-to-zero is churn. | This gives the CFO a transparent bridge from source-system activity to board storytelling. | Complex migrations or plan timing issues may show as contraction/churn instead of a cleaner transfer. | 2026-04-15 |
| 3 | CAC uses blended spend divided by new customers, while channel views use the attributed-deals export as a first-touch-like approximation. | The brief says attribution is messy and explicitly allows a defensible documented shortcut. | Channel CAC may over- or understate efficiency for overlapping campaigns. | 2026-04-15 |
| 4 | LTV uses monthly ARPA divided by monthly churn, with payback based on a blended 74% gross margin. | The brief gives 78% for Growth/Enterprise and 65% for Starter; a blended figure keeps the board view concise while the assumption stays documented. | Pure Starter-heavy or Enterprise-heavy slices would have slightly different payback periods. | 2026-04-15 |

## Business Logic

| # | Assumption | Rationale | Impact if Wrong | Date |
|---|-----------|-----------|----------------|------|
| 1 | Overlapping Stripe and Chargebee subscriptions with strong name confidence are treated as duplicate-account candidates; short non-overlapping gaps are treated as migrations. | This matches the CFO’s duplicate-account concern and the test expectations in the repo. | A legitimate multi-product customer could require manual reclassification. | 2026-04-15 |
| 2 | Salesforce account matching uses normalized company names as the canonical bridge when no explicit external billing IDs exist. | The CRM export does not include reliable Stripe/Chargebee identifiers, so name normalization is the most practical stitch key. | Some accounts may remain unmatched or inherit the wrong region/segment metadata. | 2026-04-15 |
| 3 | Closed-won opportunities without active billing evidence are flagged as pipeline mismatches; stale negotiations are treated as zombie deals. | Those two cases were called out directly in the CFO brief. | Pipeline hygiene counts may be aggressive if billing start dates lag CRM close dates. | 2026-04-15 |

## Exclusions & Edge Cases

| # | Assumption | Rationale | Impact if Wrong | Date |
|---|-----------|-----------|----------------|------|
| 1 | Trial subscriptions are excluded from recurring-revenue calculations unless explicitly included in a reconciliation routine. | Trials are not board-grade ARR and the brief prioritized defensible actuals. | Near-conversion pipeline momentum is understated. | 2026-04-15 |
| 2 | Health scoring defaults missing NPS to a neutral midpoint rather than zero. | No-response is weaker evidence than an actual detractor score. | Some silent accounts may look healthier than they should. | 2026-04-15 |
| 3 | Partner deal margin handling is acknowledged in architecture/docs, but the main dashboard keeps partner economics as a documented input rather than a separate board tab. | The highest-risk board asks were ARR, discrepancies, retention, duplicates, health, and pipeline. | Net-vs-gross channel detail may still need a follow-up finance view. | 2026-04-15 |
