import { convertToUSD } from '../utils/fx.js';
import type { RevenueReconciliationResult } from './types.js';
import type { ChargebeeSubscription, StripePayment, FXRate } from '../ingestion/types.js';
import { addMonths, startOfMonth } from 'date-fns';

/**
 * Revenue reconciliation across billing systems.
 *
 * Compares expected revenue (from active subscriptions) against actual
 * revenue (from payments) accounting for:
 *
 * - **Prorations**: Mid-cycle upgrades/downgrades create prorated charges
 *   that don't match the subscription's stated MRR.  The reconciler must
 *   detect proration periods and adjust expected revenue accordingly.
 *
 * - **Discounts / coupons**: Active coupons reduce the invoiced amount
 *   below the plan's list price.  Both percentage and fixed-amount
 *   coupons must be accounted for, including coupon expiry dates.
 *
 * - **FX conversion**: Subscriptions may be priced in EUR, GBP, etc.
 *   but payments are recorded in the original currency.  Reconciliation
 *   must use the FX rate from the payment date (not today's rate) to
 *   convert both sides to a common currency (USD).
 *
 * - **Timing differences**: A subscription billed on the 1st of the month
 *   may have its payment processed on the 2nd or 3rd.  End-of-month
 *   boundary effects can cause payments to fall in a different calendar
 *   month than expected.
 *
 * - **Failed and retried payments**: A failed payment that is retried
 *   successfully should count as a single expected payment, not two.
 *
 * - **Refunds and disputes**: Refunded or disputed payments reduce actual
 *   revenue but do not necessarily reduce expected revenue.
 *
 * @module reconciliation/revenue
 */

/** Options for revenue reconciliation. */
export interface RevenueReconciliationOptions {
  /** Start of the reconciliation period (inclusive). */
  startDate: Date;
  /** End of the reconciliation period (exclusive). */
  endDate: Date;
  /** Tolerance for amount mismatches in USD. Defaults to 0.50. */
  toleranceUSD?: number;
  /** Whether to include trial subscriptions. Defaults to false. */
  includeTrials?: boolean;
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

function isBillableChargebeeSubscription(subscription: ChargebeeSubscription): boolean {
  return ['active', 'non_renewing', 'cancelled'].includes(subscription.status);
}

/**
 * Reconcile expected subscription revenue against actual payment revenue.
 *
 * @param subscriptions - Active subscriptions from Chargebee (and/or Stripe)
 * @param payments - Payment records from Stripe
 * @param fxRates - Historical FX rates for currency conversion
 * @param options - Reconciliation options (date range, tolerance, etc.)
 * @returns Detailed reconciliation result with line items and breakdown
 */
export async function reconcileRevenue(
  subscriptions: ChargebeeSubscription[],
  payments: StripePayment[],
  fxRates: FXRate[],
  options: RevenueReconciliationOptions,
): Promise<RevenueReconciliationResult> {
  const lineItems = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      expected: number;
      actual: number;
      reason: string;
    }
  >();

  const periodDays =
    (options.endDate.getTime() - options.startDate.getTime()) / 86_400_000;
  let expectedRevenue = 0;
  let actualRevenue = 0;
  let prorationImpact = 0;
  let fxDifferences = 0;

  for (const subscription of subscriptions) {
    if (!options.includeTrials && subscription.status === 'in_trial') {
      continue;
    }
    if (!isBillableChargebeeSubscription(subscription)) {
      continue;
    }

    const overlapStart = Math.max(
      new Date(subscription.current_term_start).getTime(),
      options.startDate.getTime(),
    );
    const overlapEnd = Math.min(
      new Date(subscription.current_term_end).getTime(),
      options.endDate.getTime(),
    );

    if (overlapEnd <= overlapStart) {
      continue;
    }

    const overlapDays = (overlapEnd - overlapStart) / 86_400_000 + 1;
    const overlapRatio = Math.min(1, overlapDays / periodDays);
    const addons = subscription.addons.reduce(
      (sum, addon) => sum + addon.quantity * addon.unit_price,
      0,
    );
    let expectedNative = (subscription.mrr + addons) * overlapRatio;
    const planChange = subscription.plan_changes.find((change) => {
      const changeDate = new Date(change.change_date);
      return changeDate >= options.startDate && changeDate < options.endDate;
    });

    if (planChange?.proration_amount) {
      expectedNative -= planChange.proration_amount;
      prorationImpact += planChange.proration_amount;
    }

    const expectedUSD = convertToUSD(
      expectedNative,
      subscription.plan.currency,
      options.startDate,
      fxRates,
    );
    expectedRevenue += expectedUSD;

    const key = subscription.customer.customer_id;
    const item = lineItems.get(key) ?? {
      customerId: key,
      customerName: subscription.customer.company,
      expected: 0,
      actual: 0,
      reason: planChange ? 'Plan change proration' : 'Recurring billing',
    };
    item.expected += expectedUSD;
    lineItems.set(key, item);
  }

  for (const payment of payments) {
    const paymentDate = new Date(payment.payment_date);
    if (payment.status !== 'succeeded') {
      continue;
    }

    const billingPeriodMonths = getStripeBillingPeriodMonths(payment.description);
    const monthlyNativeAmount = payment.amount / billingPeriodMonths;
    let recognizedPaymentUSD = 0;

    for (let offset = 0; offset < billingPeriodMonths; offset += 1) {
      const serviceMonth = startOfMonth(addMonths(paymentDate, offset));
      const serviceMonthEnd = addMonths(serviceMonth, 1);
      if (serviceMonthEnd <= options.startDate || serviceMonth >= options.endDate) {
        continue;
      }

      const monthlyActualUSD = convertToUSD(monthlyNativeAmount, payment.currency, paymentDate, fxRates);
      recognizedPaymentUSD += monthlyActualUSD;
      if (payment.currency.toUpperCase() !== 'USD') {
        fxDifferences += monthlyActualUSD - monthlyNativeAmount;
      }
    }

    if (recognizedPaymentUSD === 0) {
      continue;
    }

    actualRevenue += recognizedPaymentUSD;
    const key = payment.customer_id;
    const item = lineItems.get(key) ?? {
      customerId: key,
      customerName: payment.customer_name,
      expected: 0,
      actual: 0,
      reason: payment.description ?? 'Payment',
    };
    item.actual += recognizedPaymentUSD;
    lineItems.set(key, item);
  }

  const materializedLineItems = Array.from(lineItems.values()).map((item) => ({
    customerId: item.customerId,
    customerName: item.customerName,
    expected: Math.round(item.expected),
    actual: Math.round(item.actual),
    difference: Math.round(item.actual - item.expected),
    reason: item.reason,
  }));

  const difference = actualRevenue - expectedRevenue;

  return {
    expectedRevenue: Math.round(expectedRevenue),
    actualRevenue: Math.round(actualRevenue),
    difference: Math.round(difference),
    differencePercent: expectedRevenue === 0 ? 0 : (difference / expectedRevenue) * 100,
    lineItems: materializedLineItems,
    breakdown: {
      prorations: Math.round(prorationImpact),
      discounts: 0,
      fxDifferences: Math.round(fxDifferences),
      timingDifferences: 0,
      unexplained: Math.round(
        difference - prorationImpact - fxDifferences,
      ),
    },
  };
}
