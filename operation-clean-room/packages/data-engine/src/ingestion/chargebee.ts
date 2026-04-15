import { join } from 'node:path';
import { loadJSON } from './json-loader.js';
import { ChargebeeSubscription } from './types.js';

/**
 * Load and normalize Chargebee subscription data.
 *
 * Chargebee subscriptions have a deeply nested JSON structure that requires
 * careful handling:
 *
 * - **Nested customer object**: Customer details are embedded inside each
 *   subscription.  The same customer may appear across multiple subscriptions
 *   and must be de-duplicated.
 *
 * - **Coupons**: Subscriptions may have one or more coupons with percentage
 *   or fixed-amount discounts.  Coupons can have expiry dates, so MRR
 *   calculations must check whether coupons are still active.
 *
 * - **Plan changes**: A subscription's `plan_changes` array records every
 *   upgrade, downgrade, or lateral move.  Proration amounts on plan changes
 *   affect revenue recognition for the period in which they occur.
 *
 * - **Trial handling**: Subscriptions in `in_trial` status have a `trial_end`
 *   date on their plan object.  These should generally be excluded from ARR
 *   unless specifically requested.  When a trial converts, the first payment
 *   date may differ from the subscription creation date.
 *
 * - **Addons**: Additional line items that contribute to MRR but are tracked
 *   separately from the base plan price.
 *
 * @param dataDir - Path to the data directory
 * @returns Normalized Chargebee subscription records
 */
export async function loadChargebeeSubscriptions(
  dataDir: string,
): Promise<ChargebeeSubscription[]> {
  interface RawSubscription {
    id: string;
    customer: {
      id: string;
      company: string;
      email: string;
    };
    plan: {
      id: string;
      name: string;
      price: number;
      currency: string;
      interval: 'month' | 'year';
    };
    status: ChargebeeSubscription['status'];
    trial_end: string | null;
    created_at: string;
    cancelled_at: string | null;
    current_term_start: string;
    current_term_end: string;
    addons?: Array<{
      id: string;
      name: string;
      quantity?: number;
      unit_price?: number;
    }>;
    coupons?: Array<{
      id: string;
      name: string;
      discount_type?: 'percentage' | 'fixed_amount';
      discount_value?: number;
      apply_on?: 'invoice_amount' | 'each_specified_item';
      valid_from?: string;
      valid_till?: string | null;
    }>;
    plan_changes?: ChargebeeSubscription['plan_changes'];
    metadata?: Record<string, unknown>;
  }

  const payload = await loadJSON<{ subscriptions: RawSubscription[] }>(
    join(dataDir, 'chargebee_subscriptions.json'),
  );

  return payload.subscriptions.map((subscription) => {
    const billingPeriod =
      subscription.plan.interval === 'year' ? 12 : 1;
    const monthlyPrice =
      subscription.plan.interval === 'year'
        ? Math.round(subscription.plan.price / 12)
        : subscription.plan.price;

    return {
      subscription_id: subscription.id,
      customer: {
        customer_id: subscription.customer.id,
        first_name: '',
        last_name: '',
        email: subscription.customer.email,
        company: subscription.customer.company,
        billing_address: {
          line1: '',
          city: '',
          state: '',
          country: '',
          zip: '',
        },
      },
      plan: {
        plan_id: subscription.plan.id,
        plan_name: subscription.plan.name,
        price: subscription.plan.price,
        currency: subscription.plan.currency.toLowerCase(),
        billing_period: billingPeriod,
        billing_period_unit: 'month',
        trial_end: subscription.trial_end,
      },
      status: subscription.status,
      current_term_start: subscription.current_term_start,
      current_term_end: subscription.current_term_end,
      created_at: subscription.created_at,
      cancelled_at: subscription.cancelled_at,
      cancel_reason: null,
      mrr: monthlyPrice,
      coupons: (subscription.coupons ?? []).map((coupon) => ({
        coupon_id: coupon.id,
        coupon_name: coupon.name,
        discount_type: coupon.discount_type ?? 'fixed_amount',
        discount_value: coupon.discount_value ?? 0,
        apply_on: coupon.apply_on ?? 'invoice_amount',
        valid_from: coupon.valid_from ?? subscription.created_at,
        valid_till: coupon.valid_till ?? null,
      })),
      plan_changes: subscription.plan_changes ?? [],
      addons: (subscription.addons ?? []).map((addon) => ({
        addon_id: addon.id,
        addon_name: addon.name,
        quantity: addon.quantity ?? 1,
        unit_price: addon.unit_price ?? 0,
      })),
      metadata: subscription.metadata ?? {},
    };
  });
}
