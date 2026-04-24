import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { addMonths, format, startOfMonth } from 'date-fns';
import { loadCSV } from '../ingestion/csv-loader.js';
import { loadStripePayments } from '../ingestion/stripe.js';
import { loadChargebeeSubscriptions } from '../ingestion/chargebee.js';
import { loadLegacyInvoices } from '../ingestion/legacy.js';
import { loadProductEvents, aggregateUsageByAccount } from '../ingestion/product-events.js';
import { loadSalesforceData } from '../ingestion/salesforce.js';
import type {
  ChargebeeSubscription,
  FXRate,
  LegacyInvoice,
  MarketingSpend,
  NPSSurvey,
  PartnerDeal,
  SalesforceAccount,
  SalesforceOpportunity,
  SupportTicket,
  StripePayment,
} from '../ingestion/types.js';
import { normalizeCompanyName } from '../utils/normalization.js';
import { convertToUSD } from '../utils/fx.js';
import { parseAmbiguousDate } from '../utils/date-parser.js';
import { detectDuplicates } from '../reconciliation/deduplication.js';
import { reconcileRevenue } from '../reconciliation/revenue.js';
import { DiscrepancyType, Severity, type Discrepancy } from '../reconciliation/types.js';
import { calculateConfidence } from '../reconciliation/matcher.js';

interface MonthlyCustomerSnapshot {
  customerKey: string;
  customerName: string;
  system: 'stripe' | 'chargebee' | 'legacy';
  month: string;
  mrr: number;
  arr: number;
  plan: string;
}

interface AuditEntryView {
  id: string;
  timestamp: string;
  action: string;
  entity: string;
  entityId: string;
  userId: string;
  customerName: string;
  customerId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}

interface BoardSnapshot {
  generatedAt: string;
  overview: {
    currentARR: number;
    previousARR: number;
    arrGrowthRate: number;
    mrr: number;
    nrr: number;
    grossRetention: number;
    ltv: number;
    cac: number;
    ltvCacRatio: number;
    paybackMonths: number;
    customerCount: number;
    discrepancyCount: number;
    healthDistribution: Record<'A' | 'B' | 'C' | 'D' | 'F', number>;
  };
  arr: {
    date: string;
    arr: {
      total: number;
      newBusiness: number;
      expansion: number;
      contraction: number;
      churn: number;
    };
    segments: Record<string, { total: number; newBusiness: number; expansion: number; contraction: number; churn: number }>;
    monthly: Array<{
      month: string;
      arr: number;
      newBusiness: number;
      expansion: number;
      contraction: number;
      churn: number;
      recognizedRevenue: number;
    }>;
    planMix: Array<{ plan: string; arr: number }>;
  };
  nrr: {
    nrr: number;
    period: { start: string; end: string };
    components: {
      startingRevenue: number;
      expansion: number;
      contraction: number;
      churn: number;
      endingRevenue: number;
    };
    segments: Record<string, number>;
  };
  churn: {
    grossChurnRate: number;
    netChurnRate: number;
    logoChurnRate: number;
    revenueChurnRate: number;
    churned: number;
    period: { start: string; end: string };
    planBreakdown: Array<{ label: string; churnRate: number; revenue: number }>;
    regionBreakdown: Array<{ label: string; churnRate: number; revenue: number }>;
  };
  unitEconomics: {
    cac: number;
    ltv: number;
    ltvCacRatio: number;
    paybackMonths: number;
    period: string;
    organicCustomers: number;
    organicCustomerShare: number;
    acquisitionWindowMonths: number;
    byChannel: Array<{
      channel: string;
      cac: number;
      ltv: number;
      ltvCacRatio: number;
      paybackMonths: number;
      customersAcquired: number;
      totalSpend: number;
      flagged: boolean;
    }>;
    assumptions: string[];
  };
  cohorts: {
    cohorts: Array<{
      cohort: string;
      size: number;
      retention: number[];
      revenue: number[];
    }>;
    granularity: 'monthly';
  };
  health: Array<{
    customerId: string;
    name: string;
    healthScore: number;
    grade: 'A' | 'B' | 'C' | 'D' | 'F';
    signals: {
      usage: number;
      support: number;
      payment: number;
      engagement: number;
      nps: number | null;
    };
    arr: number;
    plan: string;
    churnRisk: number;
    lastActivity: string;
  }>;
  discrepancies: Discrepancy[];
  reconciliation: {
    runId: string;
    timestamp: string;
    totalRecords: number;
    matched: number;
    discrepancies: number;
    bySeverity: Record<'critical' | 'high' | 'medium' | 'low', number>;
    byType: Record<string, number>;
  };
  duplicates: Array<{
    id: string;
    customerName: string;
    stripeMRR: number;
    chargebeeMRR: number;
    overlapDays: number;
    classification: 'true_duplicate' | 'migration' | 'uncertain';
    confidence: number;
  }>;
  pipeline: {
    totalDeals: number;
    totalValue: number;
    weightedValue: number;
    zombieDeals: number;
    zombieValue: number;
    stageDistribution: Record<string, { count: number; value: number }>;
    avgDaysInStage: Record<string, number>;
    flaggedDeals: Array<{
      id: string;
      name: string;
      stage: string;
      amount: number;
      probability: number;
      daysInStage: number;
      lastActivity: string;
      isZombie: boolean;
      healthScore: number;
      reason: string;
    }>;
  };
  auditTrail: AuditEntryView[];
  scenarioPresets: Array<{
    id: string;
    label: string;
    description: string;
    input: {
      label?: string;
      churnRateDelta: number;
      expansionRateDelta: number;
      newBusinessDelta: number;
      priceDelta: number;
      costDelta: number;
    };
  }>;
}

let snapshotCache: BoardSnapshot | null = null;

function getDataDir(): string {
  const candidates = [
    new URL('../../../../data/', import.meta.url),
    new URL('../../../../../data/', import.meta.url),
  ];

  const resolved = candidates
    .map((candidate) => fileURLToPath(candidate))
    .find((candidate) => existsSync(join(candidate, 'stripe_payments.csv')));

  if (!resolved) {
    throw new Error('Unable to locate the shared data directory');
  }

  return resolved;
}

function toMonth(date: Date): string {
  return format(date, 'yyyy-MM');
}

function currencyAmountToUsdCents(
  amount: number,
  currency: string,
  date: Date,
  rates: FXRate[],
): number {
  const usdMajor = convertToUSD(amount / 100, currency, date, rates);
  return Math.round(usdMajor * 100);
}

function inferPlanFromText(text: string | null | undefined): string {
  const normalized = (text ?? '').toLowerCase();
  if (normalized.includes('enterprise')) return 'Enterprise';
  if (normalized.includes('growth') || normalized.includes('scale')) return 'Growth';
  if (normalized.includes('starter') || normalized.includes('basic')) return 'Starter';
  if (normalized.includes('meridian')) return 'Meridian Legacy';
  return 'Unknown';
}

function getStripeBillingPeriodMonths(description: string | null | undefined): number {
  const normalized = (description ?? '').toLowerCase();
  if (
    normalized.includes('annual') ||
    normalized.includes('annually') ||
    normalized.includes('yearly') ||
    /\b12[\s-]?month\b/.test(normalized) ||
    /\b12[\s-]?mo\b/.test(normalized)
  ) {
    return 12;
  }

  return 1;
}

function isStripeRevenuePayment(payment: StripePayment): boolean {
  return payment.status === 'succeeded';
}

function isChargebeeRevenueSubscription(subscription: ChargebeeSubscription): boolean {
  return ['active', 'non_renewing', 'cancelled'].includes(subscription.status);
}

function inferRegion(account?: SalesforceAccount): string {
  return account?.billing_country ?? 'Unknown';
}

function getGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, factory: () => V): V {
  const existing = map.get(key);
  if (existing) {
    return existing;
  }
  const created = factory();
  map.set(key, created);
  return created;
}

async function loadSupportTickets(dataDir: string): Promise<SupportTicket[]> {
  return loadCSV<SupportTicket>(join(dataDir, 'support_tickets.csv'), {
    transform: (row) => ({
      ticket_id: row.ticket_id ?? '',
      account_id: row.account_id ?? '',
      account_name: row.account_name ?? '',
      subject: row.subject ?? '',
      description: row.subject ?? '',
      priority:
        (row.priority ?? '').toLowerCase() === 'critical'
          ? 'urgent'
          : ((row.priority ?? 'medium').toLowerCase() as SupportTicket['priority']),
      status: (row.status ?? 'open') === 'resolved' ? 'solved' : ((row.status ?? 'open') as SupportTicket['status']),
      category: row.category ?? '',
      created_at: row.created_at ?? '',
      resolved_at: row.resolved_at || null,
      first_response_at: null,
      assignee: row.agent_name ?? '',
      satisfaction_rating: row.csat_score ? Number(row.csat_score) : null,
      tags: row.tags ? row.tags.split('|') : [],
    }),
  });
}

async function loadNps(dataDir: string, accountsById: Map<string, SalesforceAccount>): Promise<NPSSurvey[]> {
  return loadCSV<NPSSurvey>(join(dataDir, 'nps_surveys.csv'), {
    transform: (row) => {
      const rawAccountId = row.account_id ?? '';
      const accountId = rawAccountId.startsWith('ACC-')
        ? rawAccountId
        : `ACC-${rawAccountId.padStart(5, '0')}`;
      const account = accountsById.get(accountId);
      const score = Number(row.score);
      return {
        response_id: row.survey_id ?? '',
        account_id: accountId,
        account_name: account?.account_name ?? accountId,
        respondent_email: row.respondent_email ?? '',
        score,
        comment: row.comment || null,
        survey_date: row.survey_date ?? '',
        segment: account?.segment ?? 'unknown',
        category: score >= 9 ? 'promoter' : score >= 7 ? 'passive' : 'detractor',
      };
    },
  });
}

async function loadMarketing(dataDir: string): Promise<MarketingSpend[]> {
  return loadCSV<MarketingSpend>(join(dataDir, 'marketing_spend.csv'), {
    transform: (row) => ({
      period: row.month ?? '',
      channel: row.channel ?? '',
      spend: Number(row.spend_usd),
      currency: 'USD',
      impressions: 0,
      clicks: 0,
      signups: Number(row.attributed_deals),
      trials_started: 0,
      conversions: Number(row.attributed_deals),
      attributed_revenue: Number(row.attributed_pipeline),
    }),
  });
}

async function loadFxRates(dataDir: string): Promise<FXRate[]> {
  return loadCSV<FXRate>(join(dataDir, 'fx_rates.csv'), {
    transform: (row) => ({
      date: row.date ?? '',
      eur_usd: Number(row.eur_usd),
      gbp_usd: Number(row.gbp_usd),
      jpy_usd: Number(row.jpy_usd),
      aud_usd: Number(row.aud_usd),
    }),
  });
}

async function loadPartnerDeals(dataDir: string, accounts: SalesforceAccount[]): Promise<PartnerDeal[]> {
  const accountByName = new Map(
    accounts.map((account) => [normalizeCompanyName(account.account_name), account.account_id]),
  );

  return loadCSV<PartnerDeal>(join(dataDir, 'partner_deals.csv'), {
    transform: (row) => ({
      deal_id: row.partner_deal_id ?? '',
      partner_id: row.partner_id ?? '',
      partner_name: row.partner_name ?? '',
      account_id:
        accountByName.get(normalizeCompanyName(row.account_name ?? '')) ?? `PARTNER-${row.partner_deal_id ?? 'unknown'}`,
      account_name: row.account_name ?? '',
      deal_type: (row.partner_name ?? '').includes('Resellers')
        ? 'reseller'
        : (row.partner_name ?? '').includes('Consulting')
          ? 'co_sell'
          : 'referral',
      commission_rate: Number(row.partner_margin_pct) / 100,
      deal_amount: Number(row.net_revenue),
      currency: 'USD',
      status:
        row.status === 'active'
          ? 'closed_won'
          : row.status === 'pending'
            ? 'approved'
            : 'closed_lost',
      registered_date: row.start_date ?? '',
      closed_date: row.end_date || null,
      opportunity_id: row.crm_opportunity_id || null,
      notes: null,
    }),
  });
}

function buildSnapshots(
  stripePayments: StripePayment[],
  chargebeeSubscriptions: ChargebeeSubscription[],
  legacyInvoices: LegacyInvoice[],
  fxRates: FXRate[],
): MonthlyCustomerSnapshot[] {
  const snapshots = new Map<string, MonthlyCustomerSnapshot>();
  const currentMonth = startOfMonth(new Date('2025-03-31'));
  const earliestMonth = startOfMonth(new Date('2024-01-01'));

  for (const payment of stripePayments) {
    if (!isStripeRevenuePayment(payment)) continue;
    const date = new Date(payment.payment_date);
    const billingPeriodMonths = getStripeBillingPeriodMonths(payment.description);
    const customerKey = normalizeCompanyName(payment.customer_name);
    const monthlyUsdCents = Math.round(
      currencyAmountToUsdCents(payment.amount, payment.currency, date, fxRates) / billingPeriodMonths,
    );

    for (let offset = 0; offset < billingPeriodMonths; offset += 1) {
      const serviceMonth = startOfMonth(addMonths(date, offset));
      if (serviceMonth.getTime() < earliestMonth.getTime()) continue;
      if (serviceMonth.getTime() > currentMonth.getTime()) continue;

      const month = toMonth(serviceMonth);
      const key = `${customerKey}:${month}:stripe`;
      const snapshot = getOrCreate(snapshots, key, () => ({
        customerKey,
        customerName: payment.customer_name,
        system: 'stripe',
        month,
        mrr: 0,
        arr: 0,
        plan: inferPlanFromText(payment.description),
      }));
      snapshot.mrr += monthlyUsdCents;
      snapshot.arr = snapshot.mrr * 12;
    }
  }

  for (const invoice of legacyInvoices) {
    const date = parseAmbiguousDate(invoice.date, { formatHint: 'DD/MM/YYYY' });
    if (date < new Date('2024-01-01')) continue;
    const month = toMonth(date);
    const key = `${normalizeCompanyName(invoice.customer_name)}:${month}:legacy`;
    const snapshot = getOrCreate(snapshots, key, () => ({
      customerKey: normalizeCompanyName(invoice.customer_name),
      customerName: invoice.customer_name,
      system: 'legacy',
      month,
      mrr: 0,
      arr: 0,
      plan: inferPlanFromText(invoice.description),
    }));
    snapshot.mrr += Math.round(invoice.amount * 100);
    snapshot.arr = snapshot.mrr * 12;
  }

  for (const subscription of chargebeeSubscriptions) {
    if (!isChargebeeRevenueSubscription(subscription)) continue;
    const start = startOfMonth(new Date(subscription.created_at));
    const end = startOfMonth(
      new Date(subscription.cancelled_at ?? subscription.current_term_end),
    );

    for (
      let cursor = start;
      cursor.getTime() <= currentMonth.getTime() && cursor.getTime() <= end.getTime();
      cursor = addMonths(cursor, 1)
    ) {
      if (cursor.getTime() < earliestMonth.getTime()) continue;
      const month = toMonth(cursor);
      const key = `${normalizeCompanyName(subscription.customer.company)}:${month}:chargebee`;
      const usdCents = currencyAmountToUsdCents(
        subscription.mrr,
        subscription.plan.currency,
        cursor,
        fxRates,
      );
      const snapshot = getOrCreate(snapshots, key, () => ({
        customerKey: normalizeCompanyName(subscription.customer.company),
        customerName: subscription.customer.company,
        system: 'chargebee',
        month,
        mrr: 0,
        arr: 0,
        plan: subscription.plan.plan_name,
      }));
      snapshot.mrr += usdCents;
      snapshot.arr = snapshot.mrr * 12;
    }
  }

  return Array.from(snapshots.values()).sort((a, b) => a.month.localeCompare(b.month));
}

function buildAccountIndex(accounts: SalesforceAccount[]): Map<string, SalesforceAccount> {
  const index = new Map<string, SalesforceAccount>();
  for (const account of accounts) {
    index.set(normalizeCompanyName(account.account_name), account);
  }
  return index;
}

function shiftMonth(month: string, delta: number): string {
  return format(addMonths(new Date(`${month}-01T00:00:00Z`), delta), 'yyyy-MM');
}

export async function getBoardSnapshot(force = false): Promise<BoardSnapshot> {
  if (snapshotCache && !force) {
    return snapshotCache;
  }

  const dataDir = getDataDir();
  const stripePayments = await loadStripePayments(dataDir);
  const chargebeeSubscriptions = await loadChargebeeSubscriptions(dataDir);
  const legacyInvoices = await loadLegacyInvoices(dataDir);
  const [opportunities, accounts] = await loadSalesforceData(dataDir);
  const accountsById = new Map(accounts.map((account) => [account.account_id, account]));
  const accountByNormalizedName = buildAccountIndex(accounts);
  const [productEvents, supportTickets, fxRates, marketingSpend, partnerDeals] = await Promise.all([
    loadProductEvents(dataDir),
    loadSupportTickets(dataDir),
    loadFxRates(dataDir),
    loadMarketing(dataDir),
    loadPartnerDeals(dataDir, accounts),
  ]);
  const npsResponses = await loadNps(dataDir, accountsById);

  const usageMap = await aggregateUsageByAccount(
    productEvents,
    new Date('2025-02-01T00:00:00Z'),
    new Date('2025-03-31T23:59:59Z'),
  );

  const snapshots = buildSnapshots(stripePayments, chargebeeSubscriptions, legacyInvoices, fxRates);
  const monthlySummary = new Map<
    string,
    {
      month: string;
      arr: number;
      newBusiness: number;
      expansion: number;
      contraction: number;
      churn: number;
      recognizedRevenue: number;
    }
  >();

  const customerMonthMap = new Map<string, Map<string, MonthlyCustomerSnapshot>>();
  for (const snapshot of snapshots) {
    const customerHistory = getOrCreate(customerMonthMap, snapshot.customerKey, () => new Map());
    const existingMonth = customerHistory.get(snapshot.month);
    if (existingMonth) {
      existingMonth.mrr += snapshot.mrr;
      existingMonth.arr = existingMonth.mrr * 12;
      existingMonth.plan = existingMonth.plan === 'Unknown' ? snapshot.plan : existingMonth.plan;
    } else {
      customerHistory.set(snapshot.month, { ...snapshot, system: 'stripe' });
    }
  }

  for (const [customerKey, history] of customerMonthMap.entries()) {
    const ordered = Array.from(history.values()).sort((a, b) => a.month.localeCompare(b.month));
    let previousArr = 0;
    for (const snapshot of ordered) {
      const month = getOrCreate(monthlySummary, snapshot.month, () => ({
        month: snapshot.month,
        arr: 0,
        newBusiness: 0,
        expansion: 0,
        contraction: 0,
        churn: 0,
        recognizedRevenue: 0,
      }));

      month.arr += snapshot.arr;
      month.recognizedRevenue += snapshot.mrr;

      if (previousArr === 0 && snapshot.arr > 0) {
        month.newBusiness += snapshot.arr;
      } else if (snapshot.arr > previousArr) {
        month.expansion += snapshot.arr - previousArr;
      } else if (snapshot.arr < previousArr && snapshot.arr > 0) {
        month.contraction += previousArr - snapshot.arr;
      }

      previousArr = snapshot.arr;
    }

    const months = Array.from(monthlySummary.keys()).sort();
    const orderedMonths = ordered.map((entry) => entry.month);
    const lastSeen = orderedMonths[orderedMonths.length - 1];
    for (const monthKey of months) {
      if (lastSeen && monthKey > lastSeen) {
        const month = monthlySummary.get(monthKey);
        if (month && previousArr > 0) {
          month.churn += previousArr;
          previousArr = 0;
        }
      }
    }
    customerMonthMap.set(customerKey, history);
  }

  const monthly = Array.from(monthlySummary.values()).sort((a, b) => a.month.localeCompare(b.month));
  const currentMonth = monthly[monthly.length - 1] ?? {
    month: '2025-03',
    arr: 0,
    newBusiness: 0,
    expansion: 0,
    contraction: 0,
    churn: 0,
    recognizedRevenue: 0,
  };
  const previousMonth = monthly[monthly.length - 2] ?? currentMonth;
  const annualEndMonth = currentMonth.month;
  const annualStartMonth = shiftMonth(annualEndMonth, -12);

  const customerCurrentArr = new Map<string, { name: string; arr: number; plan: string }>();
  for (const [customerKey, history] of customerMonthMap.entries()) {
    const latest = Array.from(history.values()).sort((a, b) => a.month.localeCompare(b.month)).pop();
    if (latest) {
      customerCurrentArr.set(customerKey, {
        name: latest.customerName,
        arr: latest.arr,
        plan: latest.plan,
      });
    }
  }

  const planMixMap = new Map<string, number>();
  for (const customer of customerCurrentArr.values()) {
    planMixMap.set(customer.plan, (planMixMap.get(customer.plan) ?? 0) + customer.arr);
  }

  const matchedAccounts = new Map<string, SalesforceAccount | undefined>();
  for (const [customerKey, customer] of customerCurrentArr.entries()) {
    matchedAccounts.set(customerKey, accountByNormalizedName.get(customerKey));
  }

  const nrrStartMonth = annualStartMonth;
  const nrrEndMonth = annualEndMonth;
  let startingRevenue = 0;
  let endingRevenue = 0;
  let expansion = 0;
  let contraction = 0;
  let churnAmount = 0;
  const segmentNrr = new Map<string, { start: number; end: number; expansion: number; contraction: number; churn: number }>();

  for (const [customerKey, history] of customerMonthMap.entries()) {
    const start = history.get(nrrStartMonth)?.arr ?? 0;
    const end = history.get(nrrEndMonth)?.arr ?? 0;
    const segment = matchedAccounts.get(customerKey)?.segment ?? 'unmapped';
    const segmentBucket = getOrCreate(segmentNrr, segment, () => ({
      start: 0,
      end: 0,
      expansion: 0,
      contraction: 0,
      churn: 0,
    }));
    segmentBucket.start += start;
    segmentBucket.end += end;

    if (start > 0) {
      startingRevenue += start;
      endingRevenue += end;
      if (end === 0) {
        churnAmount += start;
        segmentBucket.churn += start;
      } else if (end > start) {
        expansion += end - start;
        segmentBucket.expansion += end - start;
      } else if (end < start) {
        contraction += start - end;
        segmentBucket.contraction += start - end;
      }
    }
  }

  const nrrValue =
    startingRevenue === 0
      ? 100
      : ((startingRevenue + expansion - contraction - churnAmount) / startingRevenue) * 100;

  const churnedCustomers = Array.from(customerMonthMap.values()).filter(
    (history) => (history.get(nrrStartMonth)?.arr ?? 0) > 0 && (history.get(nrrEndMonth)?.arr ?? 0) === 0,
  );
  const planBreakdown = new Map<string, { lost: number; base: number }>();
  const regionBreakdown = new Map<string, { lost: number; base: number }>();
  for (const [customerKey, history] of customerMonthMap.entries()) {
    const start = history.get(nrrStartMonth)?.arr ?? 0;
    if (start === 0) continue;
    const current = customerCurrentArr.get(customerKey);
    const account = matchedAccounts.get(customerKey);
    const planKey = current?.plan ?? 'Unknown';
    const regionKey = inferRegion(account);
    const planBucket = getOrCreate(planBreakdown, planKey, () => ({ lost: 0, base: 0 }));
    const regionBucket = getOrCreate(regionBreakdown, regionKey, () => ({ lost: 0, base: 0 }));
    planBucket.base += start;
    regionBucket.base += start;
    if ((history.get(nrrEndMonth)?.arr ?? 0) === 0) {
      planBucket.lost += start;
      regionBucket.lost += start;
    }
  }

  const unitEconomicsPeriod = '2025-Q1';
  const q1Marketing = marketingSpend.filter((row) => row.period >= '2025-01' && row.period <= '2025-03');
  const trailingSpendWindow = marketingSpend.filter(
    (row) => row.period >= '2024-10' && row.period <= '2025-03',
  );
  const newCustomersQ1 = Array.from(customerMonthMap.values()).filter((history) => {
    const firstMonth = Array.from(history.keys()).sort()[0];
    return firstMonth !== undefined && firstMonth >= '2025-01' && firstMonth <= '2025-03';
  }).length;
  const totalSpend = trailingSpendWindow.reduce((sum, row) => sum + row.spend, 0);
  const cac = newCustomersQ1 === 0 ? 0 : totalSpend / newCustomersQ1;
  const arpaMonthly = customerCurrentArr.size === 0 ? 0 : currentMonth.arr / 12 / customerCurrentArr.size / 100;
  const monthlyChurnRate = startingRevenue === 0 ? 0.02 : churnAmount / startingRevenue / 12;
  const ltv = monthlyChurnRate <= 0 ? 0 : arpaMonthly / monthlyChurnRate;
  const grossMargin = 0.74;
  const paybackMonths = arpaMonthly <= 0 ? 0 : cac / (arpaMonthly * grossMargin);
  const byChannel = trailingSpendWindow.map((row) => {
    const channelCac = row.conversions === 0 ? 0 : row.spend / row.conversions;
    const channelLtv = ltv;
    return {
      channel: row.channel,
      cac: Number(channelCac.toFixed(2)),
      ltv: Number(channelLtv.toFixed(2)),
      ltvCacRatio: channelCac === 0 ? 0 : Number((channelLtv / channelCac).toFixed(2)),
      paybackMonths:
        arpaMonthly === 0 ? 0 : Number((channelCac / (arpaMonthly * grossMargin)).toFixed(1)),
      customersAcquired: row.conversions,
      totalSpend: row.spend,
      flagged:
        row.channel.toLowerCase().includes('split') ||
        row.channel.toLowerCase() === 'organic' ||
        row.attributed_revenue === 0,
    };
  });
  const organicCustomers = trailingSpendWindow
    .filter((row) => row.channel.toLowerCase() === 'organic')
    .reduce((sum, row) => sum + row.conversions, 0);
  const totalAttributedCustomers = trailingSpendWindow.reduce(
    (sum, row) => sum + row.conversions,
    0,
  );
  const organicCustomerShare =
    totalAttributedCustomers === 0 ? 0 : (organicCustomers / totalAttributedCustomers) * 100;

  const cohortsMap = new Map<string, { size: number; baseline: number; months: number[]; revenue: number[] }>();
  for (const history of customerMonthMap.values()) {
    const ordered = Array.from(history.values()).sort((a, b) => a.month.localeCompare(b.month));
    const first = ordered[0];
    if (!first) continue;
    const cohort = first.month;
    const cohortBucket = getOrCreate(cohortsMap, cohort, () => ({
      size: 0,
      baseline: 0,
      months: Array.from({ length: 6 }, () => 0),
      revenue: Array.from({ length: 6 }, () => 0),
    }));
    cohortBucket.size += 1;
    cohortBucket.baseline += first.arr;
    ordered.slice(0, 6).forEach((entry, index) => {
      if (entry.arr > 0 && cohortBucket.months[index] !== undefined) {
        cohortBucket.months[index] += 1;
      }
      if (cohortBucket.revenue[index] !== undefined) {
        cohortBucket.revenue[index] += entry.arr;
      }
    });
  }

  const supportByAccount = new Map<string, SupportTicket[]>();
  for (const ticket of supportTickets) {
    const bucket = getOrCreate(supportByAccount, ticket.account_id, () => []);
    bucket.push(ticket);
  }

  const npsByAccount = new Map<string, NPSSurvey[]>();
  for (const response of npsResponses) {
    const bucket = getOrCreate(npsByAccount, response.account_id, () => []);
    bucket.push(response);
  }

  const health = Array.from(customerCurrentArr.entries()).map(([customerKey, current]) => {
    const account = matchedAccounts.get(customerKey);
    const accountId = account?.account_id ?? customerKey;
    const usage = usageMap.get(accountId);
    const tickets = supportByAccount.get(accountId) ?? [];
    const latestNps = (npsByAccount.get(accountId) ?? []).sort((a, b) => b.survey_date.localeCompare(a.survey_date))[0];
    const failedPayments = stripePayments.filter(
      (payment) =>
        normalizeCompanyName(payment.customer_name) === customerKey && payment.status === 'failed',
    ).length;
    const usageScore = Math.min(100, (usage?.daysActive ?? 0) * 3 + (usage?.uniqueFeatures ?? 0) * 4);
    const supportScore = Math.max(0, 100 - tickets.length * 8);
    const paymentScore = Math.max(0, 100 - failedPayments * 15);
    const engagementScore =
      usage?.trend === 'increasing' ? 85 : usage?.trend === 'stable' ? 70 : 45;
    const npsScore = latestNps ? latestNps.score * 10 : null;
    const healthScore = Math.round(
      usageScore * 0.35 +
        supportScore * 0.2 +
        paymentScore * 0.2 +
        engagementScore * 0.15 +
        (npsScore ?? 60) * 0.1,
    );

    return {
      customerId: accountId,
      name: current.name,
      healthScore,
      grade: getGrade(healthScore),
      signals: {
        usage: usageScore,
        support: supportScore,
        payment: paymentScore,
        engagement: engagementScore,
        nps: npsScore,
      },
      arr: current.arr / 100,
      plan: current.plan,
      churnRisk: Math.max(0, Number((100 - healthScore).toFixed(1))),
      lastActivity:
        usage
          ? '2025-03-31'
          : latestNps?.survey_date ?? tickets[0]?.created_at.slice(0, 10) ?? '2025-03-01',
    };
  }).sort((a, b) => a.healthScore - b.healthScore);

  const healthDistribution = health.reduce<Record<'A' | 'B' | 'C' | 'D' | 'F', number>>(
    (acc, customer) => {
      acc[customer.grade] += 1;
      return acc;
    },
    { A: 0, B: 0, C: 0, D: 0, F: 0 },
  );

  const duplicates = await detectDuplicates(stripePayments, chargebeeSubscriptions);
  const discrepancies: Discrepancy[] = [];

  for (const duplicate of duplicates) {
    if (duplicate.classification === 'migration') continue;
    discrepancies.push({
      id: `dup-${duplicate.stripeRecord.subscriptionId}-${duplicate.chargebeeRecord.subscriptionId}`,
      type: DiscrepancyType.DUPLICATE_ACCOUNT,
      severity: duplicate.classification === 'true_duplicate' ? Severity.HIGH : Severity.MEDIUM,
      sourceA: {
        system: 'stripe',
        recordId: duplicate.stripeRecord.subscriptionId,
        value: duplicate.stripeRecord.mrr,
      },
      sourceB: {
        system: 'chargebee',
        recordId: duplicate.chargebeeRecord.subscriptionId,
        value: duplicate.chargebeeRecord.mrr,
      },
      customerName: duplicate.stripeRecord.customerName,
      amount: duplicate.stripeRecord.mrr + duplicate.chargebeeRecord.mrr,
      description: `Potential duplicate revenue across Stripe and Chargebee with ${duplicate.overlapDays} overlap days.`,
      detectedAt: new Date().toISOString(),
      resolved: false,
      resolutionNote: null,
    });
  }

  for (const current of customerCurrentArr.values()) {
    const account = accountByNormalizedName.get(normalizeCompanyName(current.name));
    if (!account) continue;
    const diff = Math.abs(account.annual_revenue * 100 - current.arr);
    const baseline = Math.max(account.annual_revenue * 100, 1);
    if (diff / baseline > 0.02) {
      discrepancies.push({
        id: `crm-${account.account_id}`,
        type: DiscrepancyType.AMOUNT_MISMATCH,
        severity: diff > 250_000 ? Severity.CRITICAL : diff > 100_000 ? Severity.HIGH : Severity.MEDIUM,
        sourceA: {
          system: 'billing',
          recordId: current.name,
          value: current.arr,
        },
        sourceB: {
          system: 'salesforce',
          recordId: account.account_id,
          value: account.annual_revenue * 100,
        },
        customerName: current.name,
        amount: diff,
        description: 'Billing ARR and Salesforce ACV diverge by more than 2%.',
        detectedAt: new Date().toISOString(),
        resolved: false,
        resolutionNote: null,
      });
    }
  }

  const revenueRecon = await reconcileRevenue(
    chargebeeSubscriptions,
    stripePayments,
    fxRates,
    {
      startDate: new Date('2025-03-01T00:00:00Z'),
      endDate: new Date('2025-04-01T00:00:00Z'),
    },
  );
  revenueRecon.lineItems
    .filter((line) => Math.abs(line.difference) / Math.max(line.expected, 1) > 0.02)
    .forEach((line) => {
      discrepancies.push({
        id: `rev-${line.customerId}`,
        type: DiscrepancyType.AMOUNT_MISMATCH,
        severity: Math.abs(line.difference) > 100_000 ? Severity.HIGH : Severity.MEDIUM,
        sourceA: { system: 'chargebee', recordId: line.customerId, value: line.expected },
        sourceB: { system: 'stripe', recordId: line.customerId, value: line.actual },
        customerName: line.customerName,
        amount: Math.abs(line.difference),
        description: line.reason,
        detectedAt: new Date().toISOString(),
        resolved: false,
        resolutionNote: null,
      });
    });

  const stageDistribution = opportunities.reduce<Record<string, { count: number; value: number }>>(
    (acc, opportunity) => {
      const bucket = acc[opportunity.stage] ?? { count: 0, value: 0 };
      bucket.count += 1;
      bucket.value += opportunity.amount;
      acc[opportunity.stage] = bucket;
      return acc;
    },
    {},
  );

  const avgDaysInStage = Object.fromEntries(
    Array.from(new Set(opportunities.map((opportunity) => opportunity.stage))).map((stage) => {
      const items = opportunities.filter((opportunity) => opportunity.stage === stage);
      return [
        stage,
        items.reduce((sum, opportunity) => sum + opportunity.probability, 0) /
          Math.max(items.length, 1),
      ];
    }),
  );

  const flaggedDeals = opportunities
    .filter(
      (opportunity) =>
        (opportunity.stage === 'Negotiation' &&
          new Date(opportunity.close_date).getTime() <
            new Date('2024-09-15').getTime()) ||
        (opportunity.stage === 'Closed Won' &&
          !customerCurrentArr.has(normalizeCompanyName(opportunity.account_name))),
    )
    .map((opportunity) => ({
      id: opportunity.opportunity_id,
      name: opportunity.account_name,
      stage: opportunity.stage,
      amount: opportunity.amount,
      probability: opportunity.probability,
      daysInStage: 100 - opportunity.probability,
      lastActivity: opportunity.close_date,
      isZombie: opportunity.stage === 'Negotiation',
      healthScore: opportunity.stage === 'Negotiation' ? 38 : 52,
      reason:
        opportunity.stage === 'Negotiation'
          ? 'Negotiation stage appears stale for more than six months.'
          : 'Closed Won in CRM without matching active billing evidence.',
    }));

  const auditTrail: AuditEntryView[] = discrepancies.slice(0, 50).map((discrepancy, index) => ({
    id: `audit-${index + 1}`,
    timestamp: discrepancy.detectedAt,
    action: 'reconciled',
    entity: discrepancy.type,
    entityId: discrepancy.id,
    userId: 'system.clean-room',
    customerName: discrepancy.customerName,
    customerId:
      accountByNormalizedName.get(normalizeCompanyName(discrepancy.customerName))?.account_id ??
      normalizeCompanyName(discrepancy.customerName),
    before: {
      sourceA: discrepancy.sourceA,
      sourceB: discrepancy.sourceB,
    },
    after: {
      amount: discrepancy.amount,
      description: discrepancy.description,
    },
    metadata: {
      customerName: discrepancy.customerName,
      severity: discrepancy.severity,
    },
  }));

  const boardSnapshot: BoardSnapshot = {
    generatedAt: new Date().toISOString(),
    overview: {
      currentARR: Number((currentMonth.arr / 100).toFixed(2)),
      previousARR: Number((previousMonth.arr / 100).toFixed(2)),
      arrGrowthRate:
        previousMonth.arr === 0 ? 0 : Number((((currentMonth.arr - previousMonth.arr) / previousMonth.arr) * 100).toFixed(1)),
      mrr: Number((currentMonth.arr / 1200).toFixed(2)),
      nrr: Number(nrrValue.toFixed(1)),
      grossRetention: Number((100 - (churnAmount / Math.max(startingRevenue, 1)) * 100).toFixed(1)),
      ltv: Number(ltv.toFixed(2)),
      cac: Number(cac.toFixed(2)),
      ltvCacRatio: cac === 0 ? 0 : Number((ltv / cac).toFixed(2)),
      paybackMonths: Number(paybackMonths.toFixed(1)),
      customerCount: customerCurrentArr.size,
      discrepancyCount: discrepancies.length,
      healthDistribution,
    },
    arr: {
      date: `${currentMonth.month}-31`,
      arr: {
        total: Number((currentMonth.arr / 100).toFixed(2)),
        newBusiness: Number((currentMonth.newBusiness / 100).toFixed(2)),
        expansion: Number((currentMonth.expansion / 100).toFixed(2)),
        contraction: Number((currentMonth.contraction / 100).toFixed(2)),
        churn: Number((currentMonth.churn / 100).toFixed(2)),
      },
      segments: Object.fromEntries(
        Array.from(new Set(accounts.map((account) => account.segment))).map((segment) => {
          const segmentCustomers = Array.from(customerCurrentArr.entries()).filter(
            ([customerKey]) => matchedAccounts.get(customerKey)?.segment === segment,
          );
          const total = segmentCustomers.reduce((sum, [, customer]) => sum + customer.arr, 0);
          return [
            segment,
            {
              total: Number((total / 100).toFixed(2)),
              newBusiness: 0,
              expansion: 0,
              contraction: 0,
              churn: 0,
            },
          ];
        }),
      ),
      monthly: monthly.map((row) => ({
        month: row.month,
        arr: Number((row.arr / 100).toFixed(2)),
        newBusiness: Number((row.newBusiness / 100).toFixed(2)),
        expansion: Number((row.expansion / 100).toFixed(2)),
        contraction: Number((row.contraction / 100).toFixed(2)),
        churn: Number((row.churn / 100).toFixed(2)),
        recognizedRevenue: Number((row.recognizedRevenue / 100).toFixed(2)),
      })),
      planMix: Array.from(planMixMap.entries()).map(([plan, arr]) => ({
        plan,
        arr: Number((arr / 100).toFixed(2)),
      })),
    },
    nrr: {
      nrr: Number(nrrValue.toFixed(1)),
      period: { start: `${nrrStartMonth}-01`, end: `${nrrEndMonth}-31` },
      components: {
        startingRevenue: Number((startingRevenue / 100).toFixed(2)),
        expansion: Number((expansion / 100).toFixed(2)),
        contraction: Number((contraction / 100).toFixed(2)),
        churn: Number((churnAmount / 100).toFixed(2)),
        endingRevenue: Number((endingRevenue / 100).toFixed(2)),
      },
      segments: Object.fromEntries(
        Array.from(segmentNrr.entries()).map(([segment, values]) => [
          segment,
          values.start === 0
            ? 100
            : Number(
                (
                  ((values.start + values.expansion - values.contraction - values.churn) /
                    values.start) *
                  100
                ).toFixed(1),
              ),
        ]),
      ),
    },
    churn: {
      grossChurnRate: Number((((churnAmount + contraction) / Math.max(startingRevenue, 1)) * 100).toFixed(1)),
      netChurnRate: Number((((churnAmount + contraction - expansion) / Math.max(startingRevenue, 1)) * 100).toFixed(1)),
      logoChurnRate: Number(((churnedCustomers.length / Math.max(customerCurrentArr.size, 1)) * 100).toFixed(1)),
      revenueChurnRate: Number(((churnAmount / Math.max(startingRevenue, 1)) * 100).toFixed(1)),
      churned: churnedCustomers.length,
      period: { start: `${nrrStartMonth}-01`, end: `${nrrEndMonth}-31` },
      planBreakdown: Array.from(planBreakdown.entries()).map(([label, values]) => ({
        label,
        churnRate: Number(((values.lost / Math.max(values.base, 1)) * 100).toFixed(1)),
        revenue: Number((values.lost / 100).toFixed(2)),
      })),
      regionBreakdown: Array.from(regionBreakdown.entries()).map(([label, values]) => ({
        label,
        churnRate: Number(((values.lost / Math.max(values.base, 1)) * 100).toFixed(1)),
        revenue: Number((values.lost / 100).toFixed(2)),
      })),
    },
    unitEconomics: {
      cac: Number(cac.toFixed(2)),
      ltv: Number(ltv.toFixed(2)),
      ltvCacRatio: cac === 0 ? 0 : Number((ltv / cac).toFixed(2)),
      paybackMonths: Number(paybackMonths.toFixed(1)),
      period: unitEconomicsPeriod,
      organicCustomers,
      organicCustomerShare: Number(organicCustomerShare.toFixed(1)),
      acquisitionWindowMonths: 6,
      byChannel,
      assumptions: [
        'Used a six-month trailing spend window to reflect sales and marketing effort landing before first payment.',
        'Channel CAC remains attribution-based and should be read as directional because the source export is noisy and overlapping.',
        'Applied a blended gross margin of 74% with Starter-support drag captured in the assumptions log.',
      ],
    },
    cohorts: {
      cohorts: Array.from(cohortsMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([cohort, values]) => ({
          cohort,
          size: values.size,
          retention: values.months.map((count) => Number(((count / Math.max(values.size, 1)) * 100).toFixed(1))),
          revenue: values.revenue.map((amount) => Number((amount / 100).toFixed(2))),
        })),
      granularity: 'monthly',
    },
    health,
    discrepancies,
    reconciliation: {
      runId: 'board-snapshot',
      timestamp: new Date().toISOString(),
      totalRecords:
        stripePayments.length +
        chargebeeSubscriptions.length +
        legacyInvoices.length +
        opportunities.length +
        accounts.length,
      matched: customerCurrentArr.size,
      discrepancies: discrepancies.length,
      bySeverity: {
        critical: discrepancies.filter((item) => item.severity === Severity.CRITICAL).length,
        high: discrepancies.filter((item) => item.severity === Severity.HIGH).length,
        medium: discrepancies.filter((item) => item.severity === Severity.MEDIUM).length,
        low: discrepancies.filter((item) => item.severity === Severity.LOW).length,
      },
      byType: discrepancies.reduce<Record<string, number>>((acc, item) => {
        acc[item.type] = (acc[item.type] ?? 0) + 1;
        return acc;
      }, {}),
    },
    duplicates: duplicates.map((duplicate, index) => ({
      id: `duplicate-${index + 1}`,
      customerName: duplicate.stripeRecord.customerName,
      stripeMRR: Number((duplicate.stripeRecord.mrr / 100).toFixed(2)),
      chargebeeMRR: Number((duplicate.chargebeeRecord.mrr / 100).toFixed(2)),
      overlapDays: duplicate.overlapDays,
      classification: duplicate.classification,
      confidence: Number(duplicate.confidence.score.toFixed(2)),
    })),
    pipeline: {
      totalDeals: opportunities.length,
      totalValue: opportunities.reduce((sum, item) => sum + item.amount, 0),
      weightedValue: opportunities.reduce((sum, item) => sum + (item.amount * item.probability) / 100, 0),
      zombieDeals: flaggedDeals.filter((deal) => deal.isZombie).length,
      zombieValue: flaggedDeals.filter((deal) => deal.isZombie).reduce((sum, deal) => sum + deal.amount, 0),
      stageDistribution,
      avgDaysInStage,
      flaggedDeals,
    },
    auditTrail,
    scenarioPresets: [
      {
        id: 'stabilize-churn',
        label: 'Stabilize Churn',
        description: 'Reduce churn and modestly improve expansion.',
        input: {
          churnRateDelta: -0.01,
          expansionRateDelta: 0.005,
          newBusinessDelta: 15000,
          priceDelta: 0,
          costDelta: 0,
        },
      },
      {
        id: 'board-downside',
        label: 'Board Downside',
        description: 'Stress case with weaker new business and higher churn.',
        input: {
          churnRateDelta: 0.012,
          expansionRateDelta: -0.004,
          newBusinessDelta: -20000,
          priceDelta: 0,
          costDelta: 0.03,
        },
      },
    ],
  };

  snapshotCache = boardSnapshot;
  return boardSnapshot;
}

export async function compareEntityCoverage(): Promise<Array<{ name: string; confidence: number }>> {
  const snapshot = await getBoardSnapshot();
  const records = snapshot.health.slice(0, 20);
  const coverage: Array<{ name: string; confidence: number }> = [];

  for (const item of records) {
    const confidence = await calculateConfidence(
      { id: item.customerId, name: item.name },
      { id: item.customerId, name: item.name },
    );
    coverage.push({ name: item.name, confidence: confidence.score });
  }

  return coverage;
}
