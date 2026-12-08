import { describe, expect, it } from "vitest";
import { reciprocalRankFusion } from "./rrf.js";

describe("reciprocalRankFusion", () => {
  it("boosts items appearing in both vector and full-text lists", () => {
    const vectorList = [
      { id: 10, rank: 1 },
      { id: 20, rank: 2 },
    ];
    const textList = [
      { id: 20, rank: 1 },
      { id: 30, rank: 2 },
    ];

    const fused = reciprocalRankFusion([vectorList, textList], 60);
    expect(fused[0].id).toBe(20);
    expect(fused.map((f) => f.id)).toEqual([20, 10, 30]);
  });
});
