/* ─────────────────────────────────────────────────────────────────────────────
 * Shared frontend types
 *
 * Mirrors the backend domain models and adds dashboard-specific types for
 * UI state, charting, and navigation.
 * ───────────────────────────────────────────────────────────────────────────── */

// ── Health ───────────────────────────────────────────────────────────────────

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'error';
  timestamp: string;
  uptime: number;
}

// ── Revenue & ARR ────────────────────────────────────────────────────────────

export interface ARRBreakdown {
  total: number;
  newBusiness: number;
  expansion: number;
  contraction: number;
  churn: number;
}

export interface ARRResponse {
  date: string;
  arr: ARRBreakdown;
  segments?: Record<string, ARRBreakdown>;
  monthly: Array<{
    month: string;
    arr: number;
    newBusiness: number;
    expansion: number;
    contraction: number;
    churn: number;
    recognizedRevenue: number;
  }>;
  planMix: Array<{
    plan: string;
    arr: number;
  }>;
}

export interface MetricsOverview {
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
  healthDistribution: Record<HealthGrade, number>;
}

// ── Churn ────────────────────────────────────────────────────────────────────

export interface ChurnMetrics {
  grossChurnRate: number;
  netChurnRate: number;
  logoChurnRate: number;
  revenueChurnRate: number;
  churned: number;
  period: { start: string; end: string };
  planBreakdown: Array<{ label: string; churnRate: number; revenue: number }>;
  regionBreakdown: Array<{ label: string; churnRate: number; revenue: number }>;
}

// ── NRR ──────────────────────────────────────────────────────────────────────

export interface NRRResponse {
  nrr: number;
  period: { start: string; end: string };
  components: {
    startingRevenue: number;
    expansion: number;
    contraction: number;
    churn: number;
    endingRevenue: number;
  };
  segments?: Record<string, number>;
}

// ── Unit Economics ────────────────────────────────────────────────────────────

export interface UnitEconomics {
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
}

// ── Cohorts ──────────────────────────────────────────────────────────────────

export interface CohortRow {
  cohort: string;
  size: number;
  retention: number[];
  revenue: number[];
}

export interface CohortResponse {
  cohorts: CohortRow[];
  granularity: 'monthly' | 'quarterly';
}

// ── Reconciliation & Discrepancies ───────────────────────────────────────────

export type DiscrepancySeverity = 'critical' | 'high' | 'medium' | 'low';
export type DiscrepancyType =
  | 'amount_mismatch'
  | 'missing_account'
  | 'date_mismatch'
  | 'status_mismatch'
  | 'duplicate_account'
  | 'orphan_record'
  | 'fx_discrepancy';

export interface Discrepancy {
  id: string;
  type: DiscrepancyType;
  severity: DiscrepancySeverity;
  description: string;
  sourceA: {
    system: string;
    recordId: string;
    value: string | number | null;
  };
  sourceB: {
    system: string;
    recordId: string;
    value: string | number | null;
  };
  customerName: string;
  amount: number | null;
  detectedAt: string;
  resolved: boolean;
  resolutionNote?: string;
}

export interface ReconciliationResult {
  runId: string;
  timestamp: string;
  totalRecords: number;
  matched: number;
  discrepancies: number;
  bySeverity: Record<DiscrepancySeverity, number>;
  byType: Record<string, number>;
}

export interface DuplicateRecord {
  id: string;
  customerName: string;
  stripeMRR: number;
  chargebeeMRR: number;
  overlapDays: number;
  classification: 'true_duplicate' | 'migration' | 'uncertain';
  confidence: number;
}

// ── Pipeline ─────────────────────────────────────────────────────────────────

export interface PipelineDeal {
  id: string;
  name: string;
  stage: string;
  amount: number;
  probability: number;
  daysInStage: number;
  lastActivity: string;
  isZombie: boolean;
  healthScore: number;
}

export interface PipelineQuality {
  totalDeals: number;
  totalValue: number;
  weightedValue: number;
  zombieDeals: number;
  zombieValue: number;
  stageDistribution: Record<string, { count: number; value: number }>;
  avgDaysInStage: Record<string, number>;
  flaggedDeals: Array<PipelineDeal & { reason: string }>;
}

// ── Customer Health ──────────────────────────────────────────────────────────

export type HealthGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface CustomerHealth {
  customerId: string;
  name: string;
  healthScore: number;
  grade: HealthGrade;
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
}

// ── Scenarios ────────────────────────────────────────────────────────────────

export interface ScenarioInput {
  label?: string;
  churnRateDelta: number;
  expansionRateDelta: number;
  newBusinessDelta: number;
  priceDelta: number;
  costDelta: number;
}

export interface ScenarioProjection {
  month: string;
  arr: number;
  mrr: number;
  customers: number;
}

export interface ScenarioResult {
  label: string;
  input: ScenarioInput;
  projections: ScenarioProjection[];
  endingARR: number;
  arrChange: number;
  arrChangePercent: number;
  impactBreakdown: {
    churnImpact: number;
    expansionImpact: number;
    newBusinessImpact: number;
    priceImpact: number;
  };
}

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  input: ScenarioInput;
}

// ── Audit Trail ──────────────────────────────────────────────────────────────

export interface AuditEntry {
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

// ── Frontend-Specific Types ──────────────────────────────────────────────────

export interface FilterState {
  dateRange: {
    start: string;
    end: string;
  };
  plan: string | null;
  region: string | null;
  segment: string | null;
}

export interface ChartDataPoint {
  label: string;
  [key: string]: string | number;
}

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface TableColumn<T> {
  key: string;
  label: string;
  sortable?: boolean;
  render?: (value: unknown, row: T) => React.ReactNode;
  className?: string;
  width?: string;
}

export interface NavigationItem {
  path: string;
  label: string;
  icon: string;
  badge?: string | number;
}

export interface SortState {
  key: string;
  direction: 'asc' | 'desc';
}

// ── API Response Wrappers ────────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T;
  total?: number;
}

export interface ApiError {
  error: string;
  message: string;
  statusCode: number;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
}

export interface ReconciliationFilters extends PaginationParams {
  severity?: DiscrepancySeverity;
  type?: DiscrepancyType;
  sort?: string;
}
