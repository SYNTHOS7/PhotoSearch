export interface RankedItem {
  id: number;
  rank: number;
}

export interface FusedResult {
  id: number;
  rrfScore: number;
}

/**
 * Merges ranked lists using Reciprocal Rank Fusion:
 * score(d) = sum(1 / (k + rank_i(d)))
 */
export function reciprocalRankFusion(
  lists: RankedItem[][],
  k = 60
): FusedResult[] {
  const scores = new Map<number, number>();

  for (const list of lists) {
    for (const item of list) {
      const prev = scores.get(item.id) ?? 0;
      scores.set(item.id, prev + 1 / (k + item.rank));
    }
  }

  return Array.from(scores.entries())
    .map(([id, rrfScore]) => ({ id, rrfScore }))
    .sort((a, b) => b.rrfScore - a.rrfScore);
}
