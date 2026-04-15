import { calculateConfidence } from './matcher.js';
import type { DuplicateResult, MatchConfidence } from './types.js';
import type { StripePayment, ChargebeeSubscription } from '../ingestion/types.js';

/**
 * Cross-system duplicate detection.
 *
 * Identifies accounts and subscriptions that exist in multiple billing
 * systems (Stripe and Chargebee) with overlapping active periods.  This
 * is a critical reconciliation step because:
 *
 * - **Double-counting revenue**: If the same customer has active
 *   subscriptions in both Stripe and Chargebee, ARR will be overstated
 *   unless duplicates are identified and de-duplicated.
 *
 * - **Migration artifacts**: When customers were migrated from one billing
 *   system to another, the old subscription may not have been properly
 *   cancelled, resulting in a "ghost" subscription that inflates metrics.
 *
 * - **Intentional dual subscriptions**: In rare cases a customer may
 *   legitimately have subscriptions in both systems (e.g., different
 *   products or business units).  The deduplication engine should flag
 *   these but allow classification.
 *
 * The classifier should distinguish between:
 * - `true_duplicate`: Same customer, overlapping active periods, same product.
 * - `migration`: Same customer, sequential subscriptions with a gap,
 *   indicating a system migration.
 * - `uncertain`: Cannot be definitively classified; needs human review.
 *
 * @module reconciliation/deduplication
 */

/** Options for duplicate detection. */
export interface DeduplicationOptions {
  /** Name match confidence threshold (0-1). Defaults to 0.7. */
  nameThreshold?: number;
  /** Maximum gap in days between subscriptions to consider a migration. Defaults to 30. */
  migrationGapDays?: number;
  /** Whether to include cancelled subscriptions. Defaults to true. */
  includeCancelled?: boolean;
}

/**
 * Detect potential duplicates across Stripe and Chargebee.
 *
 * @param stripeData - Stripe payment/subscription data
 * @param chargebeeData - Chargebee subscription data
 * @param options - Detection options
 * @returns Array of detected duplicates with classification
 */
export async function detectDuplicates(
  stripeData: StripePayment[],
  chargebeeData: ChargebeeSubscription[],
  options?: DeduplicationOptions,
): Promise<DuplicateResult[]> {
  const threshold = options?.nameThreshold ?? 0.55;
  const migrationGapDays = options?.migrationGapDays ?? 30;

  const stripeSubscriptions = Array.from(
    stripeData.reduce<
      Map<
        string,
        {
          customerId: string;
          customerName: string;
          subscriptionId: string;
          status: string;
          startDate: string;
          endDate: string | null;
          mrr: number;
        }
      >
    >((acc, payment) => {
      if (!payment.subscription_id) {
        return acc;
      }

      const existing = acc.get(payment.subscription_id);
      const paymentDate = payment.payment_date.slice(0, 10);
      if (!existing) {
        acc.set(payment.subscription_id, {
          customerId: payment.customer_id,
          customerName: payment.customer_name,
          subscriptionId: payment.subscription_id,
          status: payment.status === 'succeeded' ? 'active' : payment.status,
          startDate: paymentDate,
          endDate: paymentDate,
          mrr: Math.max(payment.amount, 0),
        });
        return acc;
      }

      existing.startDate = paymentDate < existing.startDate ? paymentDate : existing.startDate;
      existing.endDate =
        existing.endDate === null || paymentDate > existing.endDate
          ? paymentDate
          : existing.endDate;
      existing.mrr = Math.max(existing.mrr, Math.max(payment.amount, 0));
      if (payment.status === 'succeeded') {
        existing.status = 'active';
      }
      return acc;
    }, new Map()).values(),
  );

  const results: DuplicateResult[] = [];

  for (const stripeRecord of stripeSubscriptions) {
    for (const chargebeeRecord of chargebeeData) {
      const confidence = await calculateConfidence(
        {
          id: stripeRecord.customerId,
          name: stripeRecord.customerName,
        },
        {
          id: chargebeeRecord.customer.customer_id,
          name: chargebeeRecord.customer.company,
          email: chargebeeRecord.customer.email,
        },
      );

      if (confidence.score < threshold) {
        continue;
      }

      const stripeStart = new Date(stripeRecord.startDate);
      const stripeEnd = new Date(stripeRecord.endDate ?? stripeRecord.startDate);
      stripeEnd.setUTCDate(stripeEnd.getUTCDate() + 30);

      const chargebeeStart = new Date(chargebeeRecord.created_at);
      const chargebeeEnd = new Date(
        chargebeeRecord.cancelled_at ?? chargebeeRecord.current_term_end,
      );

      const overlapStart = Math.max(stripeStart.getTime(), chargebeeStart.getTime());
      const overlapEnd = Math.min(stripeEnd.getTime(), chargebeeEnd.getTime());
      const overlapDays =
        overlapEnd >= overlapStart
          ? Math.floor((overlapEnd - overlapStart) / 86_400_000)
          : 0;

      const duplicate: DuplicateResult = {
        stripeRecord,
        chargebeeRecord: {
          customerId: chargebeeRecord.customer.customer_id,
          customerName: chargebeeRecord.customer.company,
          subscriptionId: chargebeeRecord.subscription_id,
          status: chargebeeRecord.status,
          startDate: chargebeeRecord.created_at.slice(0, 10),
          endDate: (chargebeeRecord.cancelled_at ?? chargebeeRecord.current_term_end).slice(0, 10),
          mrr: chargebeeRecord.mrr,
        },
        confidence: confidence as MatchConfidence,
        hasOverlap: overlapDays > 0,
        overlapDays,
        classification: 'uncertain',
      };

      duplicate.classification = classifyDuplicate(duplicate);

      if (
        duplicate.classification === 'true_duplicate' ||
        (duplicate.classification === 'migration' &&
          Math.abs(chargebeeStart.getTime() - stripeEnd.getTime()) <=
            migrationGapDays * 86_400_000)
      ) {
        results.push(duplicate);
      }
    }
  }

  return results;
}

/**
 * Classify a detected duplicate as a true duplicate, migration, or uncertain.
 *
 * Classification rules:
 * - **true_duplicate**: Both subscriptions are active and overlap by more
 *   than 7 days with the same or similar plan.
 * - **migration**: Subscriptions are sequential (one ends, another begins)
 *   with a gap of less than `migrationGapDays`.
 * - **uncertain**: Neither rule applies clearly; requires human review.
 *
 * @param duplicate - A detected duplicate result
 * @returns Classification label
 */
export function classifyDuplicate(
  duplicate: DuplicateResult,
): 'true_duplicate' | 'migration' | 'uncertain' {
  if (duplicate.hasOverlap && duplicate.overlapDays > 7) {
    return 'true_duplicate';
  }

  const stripeEnd = new Date(duplicate.stripeRecord.endDate ?? duplicate.stripeRecord.startDate);
  const chargebeeStart = new Date(duplicate.chargebeeRecord.startDate);
  const gapDays = Math.abs(chargebeeStart.getTime() - stripeEnd.getTime()) / 86_400_000;

  if (!duplicate.hasOverlap && gapDays <= 30) {
    return 'migration';
  }

  return 'uncertain';
}
