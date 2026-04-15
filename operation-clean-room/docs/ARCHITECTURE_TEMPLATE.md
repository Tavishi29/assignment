# Architecture Document

## System Overview

The implementation is organized as a two-package monorepo:

- `packages/data-engine`: an Express API that loads every source export into a cached board snapshot and exposes reconciliation, metrics, scenarios, and audit endpoints.
- `packages/dashboard`: a React/Vite frontend that consumes those endpoints and renders the board-readiness views.

Data flow:

1. Raw files are loaded from `data/` via format-specific loaders.
2. Utility helpers normalize names, ambiguous dates, currencies, and subscription shapes.
3. A shared snapshot service (`src/lib/board-service.ts`) builds reusable monthly customer revenue snapshots, discrepancy sets, health scores, cohort curves, and pipeline flags.
4. Route handlers expose those derived views under `/api/*`.
5. The dashboard fetches those APIs with TanStack Query and renders charts/tables optimized for CFO and board review.

<!-- Consider including a diagram (ASCII art is fine) -->

```text
Raw exports -> Loaders/normalizers -> Board snapshot service -> Express routes -> React dashboard
   CSV/JSON/XML       names/dates/FX       revenue + QA + health      /api/*        charts + tables
```

## Data Model

### Unified Customer Model

The canonical customer identity in the current implementation is a normalized company-name key. That key is used to stitch:

- billing activity from Stripe, Chargebee, and legacy invoices
- CRM account metadata such as region and segment
- support, NPS, and product-usage signals

When a Salesforce account exists, its `account_id` becomes the preferred dashboard/customer identifier. When not, the normalized company key remains the fallback identity so the record is still audit-visible.

### Source Data Mapping

| Source | Key Fields | Links To | Issues Found |
|--------|-----------|----------|-------------|
| Stripe Payments | `customer_name`, `subscription_id`, `amount`, `currency`, `payment_date` | Normalized company key plus subscription rollups | Failed/retried payments, refunds, and multi-currency rows require interpretation |
| Chargebee Subscriptions | `customer.company`, `plan`, `created_at`, `current_term_*`, `plan_changes` | Normalized company key | Subscription-state export lacks a full invoice ledger, so monthly history is reconstructed |
| Legacy Invoices | `customer_name`, `amount`, `date`, `description` | Normalized company key | Date format ambiguity and mixed operational quality |
| Salesforce Opportunities | `account_name`, `stage`, `amount`, `contract_term_months`, `next_step` | Joined to accounts and billing by account/company name | TCV vs ACV ambiguity, stale negotiations, and escalator notes in free text |
| Salesforce Accounts | `account_name`, `region`, `industry`, `employee_count` | Primary CRM metadata for matched customers | No reliable Stripe/Chargebee external IDs in the export |
| Product Events | `account_id`, `user_id`, `feature`, `timestamp` | Direct account ID match where available | Raw events are noisy and need aggregation for board use |
| Support Tickets | `account_id`, `priority`, `status`, `csat_score` | Direct account ID match | Status naming differs from target typed model |
| NPS Surveys | numeric `account_id`, `score`, `survey_date` | Converted to `ACC-xxxxx` format, then joined to accounts | Raw IDs do not match Salesforce format directly |
| Marketing Spend | `month`, `channel`, `spend_usd`, `attributed_deals` | Used for blended/channel CAC only | Attribution is explicitly messy and overlapping |
| Plan Pricing | plan names and historical pricing | Used as reference context, not the primary revenue ledger | Not every live subscription maps cleanly to a history row |
| FX Rates | daily `*_usd` rates | Transaction-date normalization for revenue | Missing weekends/holidays require lookback behavior |
| Partner Deals | `account_name`, `partner_margin_pct`, `net_revenue` | Supporting finance context and partner-adjustment references | Gross/net handling differs from CRM opportunity values |

## Matching Strategy

The matching layer uses a lightweight composite-confidence approach:

- normalize company names aggressively
- compare domains/emails when available
- keep exact ID matches as a strong positive signal
- classify duplicates from both confidence and timeline overlap

### Entity Resolution Approach

`utils/normalization.ts` strips casing, punctuation, and legal suffixes so variants such as `Acme Corp`, `ACME Corporation Ltd.`, and `acme` all collapse to the same comparable key. That normalized name is the backbone for CRM-to-billing stitching because the provided CRM export does not contain dependable billing foreign keys.

### Confidence Scoring

Confidence combines:

- exact/shared identifiers when present
- exact domain matches
- normalized-name similarity via token overlap / exact normalized-name equality

For duplicate detection, a threshold around `0.55` is used so strong normalized-name matches are kept in scope even when domains are missing. Final duplicate classification then depends on overlap timing:

- overlapping active periods -> `true_duplicate`
- short gap between systems -> `migration`
- otherwise -> `uncertain`

## Metric Definitions

### ARR (Annual Recurring Revenue)

Definition:
Recurring customer value annualized from monthly customer snapshots built from Stripe payments, Chargebee subscriptions, and legacy invoices.

Formula:
`ARR = monthly recurring amount * 12`

Edge cases:
- Chargebee annual or multi-month billing is annualized into monthly MRR first.
- FX conversion uses the historical rate on the relevant date.
- Plan-change prorations are respected in direct reconciliation logic.
- Trials are excluded from headline board ARR.

### NRR (Net Revenue Retention)

Definition:
Quarterly retention of the customer cohort active at the start of the quarter.

Formula:
`NRR = (starting ARR + expansion - contraction - churn) / starting ARR`

Edge cases:
- New customers acquired mid-period are excluded from the base cohort.
- Customers that fall to zero are counted as churn.
- Expansion/contraction is measured from start-period ARR to end-period ARR.

### Gross Churn / Net Churn

Definition:
Gross churn shows revenue lost before expansion. Net churn nets expansion back in.

Formula:
- `Gross churn = (churn + contraction) / starting ARR`
- `Net churn = (churn + contraction - expansion) / starting ARR`

Edge cases:
- Region and plan breakdowns are derived from matched CRM metadata.
- The dashboard flags segments above the CFO’s 3% monthly threshold.

### Unit Economics (CAC, LTV, Payback)

Definition:
Board-level blended efficiency metrics plus a channel-attributed view.

Formula:
- `CAC = total sales/marketing spend / new customers`
- `LTV = monthly ARPA / monthly churn`
- `Payback = CAC / (monthly ARPA * gross margin)`

Edge cases:
- Channel CAC relies on the noisy attributed-deals export and is explicitly flagged where attribution is suspect.
- Gross margin is blended for the board view; the precise assumption is logged in the assumptions doc.

## Assumptions

See [ASSUMPTIONS_TEMPLATE.md](./ASSUMPTIONS_TEMPLATE.md) for the full log.

## Known Limitations

- The snapshot service uses a normalized-name stitch key because explicit CRM-to-billing IDs were not present in the source exports.
- The board dashboard is strong for finance review but not yet optimized for deep operational workflows like manual discrepancy triage history.
- Bundle size on the dashboard is above Vite’s default warning threshold; code-splitting would be the next frontend refinement.
- Partner margin adjustments are documented and partially modeled, but not broken out into a dedicated partner-finance screen.

## Future Extensibility

- Add a new billing source:
  Implement a new loader under `src/ingestion/`, map it into the shared monthly snapshot builder, and add any source-specific discrepancy rules in the snapshot service.
- Add a new metric:
  Extend `board-service.ts` with a new derived block, expose it through a route, and add the corresponding dashboard view/query.
- Change reconciliation cadence:
  The snapshot builder already works off date-bucketed monthly records; switching to weekly would mainly require changing the bucket function and downstream labels.
- Add a new segmentation dimension:
  Extend the CRM/account mapping to populate the extra dimension, then group by that field wherever ARR/churn/NRR segment views are computed.
