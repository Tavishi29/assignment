import { join } from 'node:path';
import { loadCSV } from './csv-loader.js';
import { SalesforceOpportunity, SalesforceAccount } from './types.js';

function parseEscalatorAcv(note: string, totalAmount: number, termMonths: number): number {
  const normalized = note.trim();
  if (!normalized) {
    return Math.round((totalAmount / Math.max(termMonths, 12)) * 12);
  }

  const yearlyMatches = Array.from(
    normalized.matchAll(/Y(\d+)\s*[:\-]?\s*\$?(\d+(?:\.\d+)?)K?/gi),
  );
  if (yearlyMatches.length > 0) {
    const firstYearAmount = Number(yearlyMatches[0]?.[2] ?? '0');
    return Math.round(firstYearAmount * 1000);
  }

  const annualEscalatorMatch = normalized.match(
    /annual escalator:\s*Y1\s*\$?(\d+(?:\.\d+)?)K/iu,
  );
  if (annualEscalatorMatch) {
    return Math.round(Number(annualEscalatorMatch[1] ?? '0') * 1000);
  }

  const rampMatch = normalized.match(/ramp:\s*Y1\s*\$?(\d+(?:\.\d+)?)K/iu);
  if (rampMatch) {
    return Math.round(Number(rampMatch[1] ?? '0') * 1000);
  }

  return Math.round((totalAmount / Math.max(termMonths, 12)) * 12);
}

/**
 * Load and normalize Salesforce CRM data (Opportunities and Accounts).
 *
 * Salesforce data introduces several reconciliation challenges:
 *
 * - **TCV vs ACV**: Opportunities have both `tcv` (Total Contract Value) and
 *   `acv` (Annual Contract Value) fields.  For multi-year deals the TCV is
 *   a multiple of ACV, but discounts and ramp deals may cause mismatches.
 *   ARR calculations should use ACV, not TCV.
 *
 * - **Opportunity stages**: The pipeline includes stages from "Prospecting"
 *   through "Closed Won" and "Closed Lost".  Only "Closed Won" opportunities
 *   should map to actual revenue, but "Commit" and "Best Case" stages are
 *   used for forecasting.  Zombie deals (open opportunities with no activity
 *   for 90+ days) are a common data quality issue.
 *
 * - **Account hierarchy**: Some accounts have a `parent_account_id` linking
 *   them in a corporate hierarchy.  Revenue roll-ups for enterprise customers
 *   must aggregate across child accounts.
 *
 * - **External ID mapping**: Accounts may have `stripe_customer_id` and/or
 *   `chargebee_customer_id` fields that map to billing systems.  These are
 *   manually entered and may be missing, outdated, or incorrect.
 *
 * - **Duplicate accounts**: The same company may appear as multiple Salesforce
 *   accounts with slightly different names (e.g., "Acme Corp" vs "ACME Inc.").
 *
 * @param dataDir - Path to the data directory
 * @returns Tuple of [opportunities, accounts]
 */
export async function loadSalesforceData(
  dataDir: string,
): Promise<[SalesforceOpportunity[], SalesforceAccount[]]> {
  const accounts = await loadCSV<SalesforceAccount>(
    join(dataDir, 'salesforce_accounts.csv'),
    {
      transform: (row) => {
        const employeeCount = Number(row.employee_count);
        const segment: SalesforceAccount['segment'] =
          employeeCount >= 1000
            ? 'enterprise'
            : employeeCount >= 250
              ? 'mid_market'
              : employeeCount >= 25
                ? 'smb'
                : 'startup';

        return {
          account_id: row.account_id,
          account_name: row.account_name,
          industry: row.industry,
          employee_count: employeeCount,
          annual_revenue: Number(row.annual_contract_value),
          billing_country: row.region,
          billing_state: row.region,
          website: row.website,
          owner_name: row.account_owner,
          owner_email: '',
          created_date: row.created_date,
          segment,
          parent_account_id: row.parent_account_id || null,
          stripe_customer_id: null,
          chargebee_customer_id: null,
        };
      },
    },
  );

  const opportunities = await loadCSV<SalesforceOpportunity>(
    join(dataDir, 'salesforce_opportunities.csv'),
    {
      transform: (row) => {
        const termMonths = Number(row.contract_term_months);
        const baseAcv = Math.round((Number(row.amount) / Math.max(termMonths, 12)) * 12);
        const note = row.next_step || '';
        const parsedAcv = note
          ? parseEscalatorAcv(note, Number(row.amount), termMonths)
          : baseAcv;

        return {
          opportunity_id: row.opportunity_id,
          account_id: row.account_id,
          account_name: row.account_name,
          opportunity_name: row.opportunity_name,
          stage: row.stage,
          amount: Number(row.amount),
          currency: row.currency,
          close_date: row.close_date,
          created_date: row.created_date,
          probability: Number(row.probability),
          forecast_category:
            row.stage === 'Closed Won'
              ? 'closed'
              : row.stage === 'Negotiation'
                ? 'commit'
                : 'pipeline',
          type:
            row.deal_type === 'Expansion'
              ? 'expansion'
              : row.deal_type === 'Renewal'
                ? 'renewal'
                : 'new_business',
          owner_name: row.owner_name,
          owner_email: '',
          next_step: row.next_step || null,
          tcv: Number(row.amount),
          acv: parsedAcv,
          contract_term_months: termMonths,
          competitor: null,
          loss_reason: null,
          partner_id: row.partner_id || null,
        };
      },
    },
  );

  return [opportunities, accounts];
}
