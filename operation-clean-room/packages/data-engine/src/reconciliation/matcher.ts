import { normalizeCompanyName } from '../utils/normalization.js';
import type { MatchResult, MatchConfidence } from './types.js';

/**
 * Fuzzy matching engine for cross-system entity resolution.
 *
 * Must handle variant company names, different ID schemes, and partial
 * matches.  The matcher should use a combination of:
 *
 * - **Exact ID matching**: When external IDs (stripe_customer_id,
 *   chargebee_customer_id) are present and valid, these are the strongest
 *   signals.
 *
 * - **Domain matching**: If both entities have a website/domain field,
 *   matching domains are a very strong signal.
 *
 * - **Fuzzy name matching**: Company names vary across systems
 *   ("Acme Corp" vs "ACME Corporation Ltd." vs "acme").  Use normalized
 *   string comparison with techniques such as:
 *   - Case folding
 *   - Stripping common suffixes (Corp, Inc, Ltd, LLC, GmbH, etc.)
 *   - Token-based similarity (Jaccard, Sørensen-Dice)
 *   - Edit distance (Levenshtein)
 *
 * - **Composite scoring**: Combine signals from multiple fields into
 *   a single confidence score using configurable weights.
 *
 * @module reconciliation/matcher
 */

/** Options for controlling the entity matching process. */
export interface MatchOptions {
  /** Minimum confidence score (0-1) to consider a match. Defaults to 0.6. */
  threshold?: number;
  /** Weight for exact ID matches. Defaults to 1.0. */
  idWeight?: number;
  /** Weight for domain matches. Defaults to 0.9. */
  domainWeight?: number;
  /** Weight for name similarity. Defaults to 0.7. */
  nameWeight?: number;
  /** Whether to allow many-to-one matches. Defaults to false. */
  allowMultipleMatches?: boolean;
}

/**
 * Match entities across two data sources using fuzzy matching.
 *
 * @param sourceA - Array of entities from the first data source
 * @param sourceB - Array of entities from the second data source
 * @param options - Matching options
 * @returns Array of match results with confidence scores
 */
export async function matchEntities(
  sourceA: Record<string, unknown>[],
  sourceB: Record<string, unknown>[],
  options?: MatchOptions,
): Promise<MatchResult[]> {
  const threshold = options?.threshold ?? 0.6;
  const results: MatchResult[] = [];

  for (const entityA of sourceA) {
    let best: MatchResult | null = null;
    for (const entityB of sourceB) {
      const confidence = await calculateConfidence(entityA, entityB);
      if (confidence.score < threshold) {
        continue;
      }

      const candidate: MatchResult = {
        entityA: {
          id: String(entityA.id ?? entityA.customer_id ?? entityA.account_id ?? ''),
          source: String(entityA.source ?? 'sourceA'),
          ...entityA,
        },
        entityB: {
          id: String(entityB.id ?? entityB.customer_id ?? entityB.account_id ?? ''),
          source: String(entityB.source ?? 'sourceB'),
          ...entityB,
        },
        confidence,
      };

      if (!best || candidate.confidence.score > best.confidence.score) {
        best = candidate;
      }
    }

    if (best) {
      results.push(best);
    }
  }

  return results;
}

/**
 * Calculate the confidence score for a potential match between two entities.
 *
 * @param entityA - First entity (must have at minimum: id, name)
 * @param entityB - Second entity (must have at minimum: id, name)
 * @returns Confidence assessment with score, matched fields, and unmatched fields
 */
export async function calculateConfidence(
  entityA: Record<string, unknown>,
  entityB: Record<string, unknown>,
): Promise<MatchConfidence> {
  const matchedFields: string[] = [];
  const unmatchedFields: string[] = [];

  const idsA = [entityA.id, entityA.customer_id, entityA.account_id].filter(Boolean);
  const idsB = [entityB.id, entityB.customer_id, entityB.account_id].filter(Boolean);
  const hasIdMatch = idsA.some((id) => idsB.includes(id));

  if (hasIdMatch) {
    matchedFields.push('id');
  } else {
    unmatchedFields.push('id');
  }

  const domainA = String(entityA.domain ?? entityA.website ?? entityA.email ?? '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]!
    .split('@')
    .pop()!;
  const domainB = String(entityB.domain ?? entityB.website ?? entityB.email ?? '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]!
    .split('@')
    .pop()!;
  const hasDomainMatch = Boolean(domainA && domainB && domainA === domainB);

  if (hasDomainMatch) {
    matchedFields.push('domain');
  } else {
    unmatchedFields.push('domain');
  }

  const nameA = normalizeCompanyName(
    String(entityA.name ?? entityA.company ?? entityA.customer_name ?? entityA.account_name ?? ''),
  );
  const nameB = normalizeCompanyName(
    String(entityB.name ?? entityB.company ?? entityB.customer_name ?? entityB.account_name ?? ''),
  );

  const tokensA = new Set(nameA.split(' ').filter(Boolean));
  const tokensB = new Set(nameB.split(' ').filter(Boolean));
  const intersection = Array.from(tokensA).filter((token) => tokensB.has(token)).length;
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;
  const exactName = nameA.length > 0 && nameA === nameB ? 1 : 0;
  const nameScore = Math.max(jaccard, exactName);

  if (nameScore >= 0.5) {
    matchedFields.push('name');
  } else {
    unmatchedFields.push('name');
  }

  const score = Math.min(
    1,
    (hasIdMatch ? 0.2 : 0) + (hasDomainMatch ? 0.45 : 0) + nameScore * 0.55,
  );

  return {
    score,
    matchedFields,
    unmatchedFields,
  };
}
