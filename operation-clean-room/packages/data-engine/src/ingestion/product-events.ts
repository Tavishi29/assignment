import { join } from 'node:path';
import { loadJSONL } from './json-loader.js';
import { ProductEvent } from './types.js';

/**
 * Load and process product usage events.
 *
 * Product events are stored as newline-delimited JSON (JSONL) which can be
 * very large (hundreds of thousands of events).  Key considerations:
 *
 * - **JSONL streaming**: The file should be read line-by-line using the
 *   streaming JSONL loader to avoid excessive memory usage.  Do NOT read
 *   the entire file into memory at once.
 *
 * - **Event aggregation**: Raw events are too granular for most analytics.
 *   Common aggregations needed:
 *   - Daily/weekly/monthly active users (DAU/WAU/MAU) per account
 *   - Feature adoption rates (unique accounts using each feature)
 *   - Usage intensity (events per user per day)
 *   - Login frequency and recency
 *
 * - **Usage metrics for health scoring**: The health scoring model needs
 *   aggregated usage signals per account:
 *   - Days active in the last 30 days
 *   - Number of unique features used
 *   - Trend direction (increasing, stable, decreasing)
 *   - Key feature engagement (API usage, integrations, exports)
 *
 * - **Timestamp handling**: All timestamps are ISO-8601 in UTC but some
 *   older events may have millisecond precision while newer ones have
 *   microsecond precision.
 *
 * @param dataDir - Path to the data directory
 * @returns Array of product events
 */
export async function loadProductEvents(dataDir: string): Promise<ProductEvent[]> {
  return loadJSONL<ProductEvent>(join(dataDir, 'product_events.jsonl'));
}

/**
 * Aggregate raw product events into per-account usage summaries.
 *
 * @param events - Raw product events
 * @param periodStart - Start of the aggregation period
 * @param periodEnd - End of the aggregation period
 * @returns Map of account_id to usage summary
 */
export async function aggregateUsageByAccount(
  events: ProductEvent[],
  periodStart: Date,
  periodEnd: Date,
): Promise<
  Map<
    string,
    {
      accountId: string;
      daysActive: number;
      uniqueUsers: number;
      uniqueFeatures: number;
      totalEvents: number;
      topFeatures: { feature: string; count: number }[];
      trend: 'increasing' | 'stable' | 'decreasing';
    }
  >
> {
  const summaries = new Map<
    string,
    {
      accountId: string;
      days: Set<string>;
      users: Set<string>;
      features: Map<string, number>;
      totalEvents: number;
      firstHalf: number;
      secondHalf: number;
    }
  >();

  for (const event of events) {
    const timestamp = new Date(event.timestamp);
    if (timestamp < periodStart || timestamp > periodEnd) {
      continue;
    }

    const summary =
      summaries.get(event.account_id) ??
      {
        accountId: event.account_id,
        days: new Set<string>(),
        users: new Set<string>(),
        features: new Map<string, number>(),
        totalEvents: 0,
        firstHalf: 0,
        secondHalf: 0,
      };

    summary.days.add(event.timestamp.slice(0, 10));
    summary.users.add(event.user_id);
    summary.features.set(
      event.feature,
      (summary.features.get(event.feature) ?? 0) + 1,
    );
    summary.totalEvents += 1;

    const midpoint =
      periodStart.getTime() + (periodEnd.getTime() - periodStart.getTime()) / 2;
    if (timestamp.getTime() <= midpoint) {
      summary.firstHalf += 1;
    } else {
      summary.secondHalf += 1;
    }

    summaries.set(event.account_id, summary);
  }

  return new Map(
    Array.from(summaries.entries()).map(([accountId, summary]) => {
      const topFeatures = Array.from(summary.features.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([feature, count]) => ({ feature, count }));

      const trend =
        summary.secondHalf > summary.firstHalf * 1.1
          ? 'increasing'
          : summary.secondHalf < summary.firstHalf * 0.9
            ? 'decreasing'
            : 'stable';

      return [
        accountId,
        {
          accountId,
          daysActive: summary.days.size,
          uniqueUsers: summary.users.size,
          uniqueFeatures: summary.features.size,
          totalEvents: summary.totalEvents,
          topFeatures,
          trend,
        },
      ];
    }),
  );
}
