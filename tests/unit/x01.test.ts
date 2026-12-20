import { describe, it, expect } from "vitest";
import {
  applyDarts,
  dartHit,
  applyTurn,
  isCheckoutPossible,
  legState,
  suggestCheckout,
  threeDartAverage,
  type Turn,
} from "@/lib/x01";

describe("applyTurn", () => {
  it("subtracts a normal score", () => {
    expect(applyTurn(501, 180)).toEqual({ kind: "ok", remaining: 321, scored: 180 });
  });
  it("busts below zero and on one", () => {
    expect(applyTurn(40, 60)).toMatchObject({ kind: "bust", remaining: 40 });
    expect(applyTurn(41, 40)).toMatchObject({ kind: "bust", remaining: 41 });
  });
  it("checks out on exactly zero", () => {
    expect(applyTurn(170, 170)).toMatchObject({ kind: "checkout", remaining: 0 });
  });
  it("rejects impossible totals and impossible finishes", () => {
    expect(applyTurn(501, 179).kind).toBe("invalid");
    expect(applyTurn(501, 181).kind).toBe("invalid");
    expect(applyTurn(169, 169).kind).toBe("invalid");
  });
});

describe("suggestCheckout", () => {
  it("knows the classic finishes", () => {
    expect(suggestCheckout(170)).toEqual(["T20", "T20", "Bull"]);
    expect(suggestCheckout(100)).toEqual(["T20", "D20"]);
    expect(suggestCheckout(40)).toEqual(["D20"]);
    expect(suggestCheckout(50)).toEqual(["Bull"]);
    expect(suggestCheckout(52)).toEqual(["20", "D16"]);
  });
  it("every suggestion adds up and ends on a double", () => {
    const val = (l: string) =>
      l === "Bull" ? 50 : l.startsWith("T") ? 3 * +l.slice(1) : l.startsWith("D") ? 2 * +l.slice(1) : +l;
    for (let r = 2; r <= 170; r++) {
      const s = suggestCheckout(r);
      if (!isCheckoutPossible(r)) {
        expect(s).toBeNull();
        continue;
      }
      expect(s, `finish for ${r}`).not.toBeNull();
      expect(s!.reduce((a, l) => a + val(l), 0)).toBe(r);
      expect(/^(D|Bull)/.test(s![s!.length - 1]!)).toBe(true);
    }
  });
});

describe("legState", () => {
  it("alternates throws, ignores busts and finds the winner", () => {
    const turns: Turn[] = [
      { player: "A", score: 100, bust: false },
      { player: "B", score: 60, bust: false },
      { player: "A", score: 0, bust: true },
    ];
    expect(legState(301, "A", turns)).toEqual({
      remainingA: 201,
      remainingB: 241,
      toThrow: "B",
      winner: null,
    });
    const won = legState(101, "B", [{ player: "B", score: 101, bust: false }]);
    expect(won.winner).toBe("B");
    expect(threeDartAverage(turns, "A")).toBe(50);
  });
});

describe("applyDarts", () => {
  it("keeps the turn open until the third dart", () => {
    expect(applyDarts(501, [dartHit("T", 20)])).toEqual({ kind: "open", scored: 60, remaining: 441 });
    expect(applyDarts(501, [dartHit("T", 20), dartHit("T", 20), dartHit("T", 20)])).toEqual({
      kind: "ok",
      scored: 180,
      remaining: 321,
    });
  });
  it("finishes only on a double or bull", () => {
    expect(applyDarts(40, [dartHit("D", 20)]).kind).toBe("checkout");
    expect(applyDarts(50, [dartHit("DB")]).kind).toBe("checkout");
    expect(applyDarts(40, [dartHit("S", 20), dartHit("S", 20)]).kind).toBe("bust");
  });
  it("busts below zero or on one, and a miss scores nothing", () => {
    expect(applyDarts(32, [dartHit("T", 20)]).kind).toBe("bust");
    expect(applyDarts(32, [dartHit("S", 16), dartHit("S", 15)]).kind).toBe("bust");
    expect(applyDarts(32, [dartHit("MISS"), dartHit("MISS"), dartHit("MISS")])).toMatchObject({
      kind: "ok",
      scored: 0,
    });
  });
});

describe("straight out (zavírání čímkoli)", () => {
  it("finishes on any dart and allows being left on 1", () => {
    expect(applyTurn(60, 60, "single").kind).toBe("checkout");
    expect(applyTurn(41, 40, "single")).toMatchObject({ kind: "ok", remaining: 1 });
    expect(applyTurn(167, 167, "single").kind).toBe("checkout");
    expect(applyTurn(40, 60, "single").kind).toBe("bust");
    expect(applyDarts(40, [dartHit("S", 20), dartHit("S", 20)], "single").kind).toBe("checkout");
    expect(applyDarts(1, [dartHit("S", 1)], "single").kind).toBe("checkout");
  });
  it("suggests the shortest straight finish", () => {
    expect(suggestCheckout(60, 3, "single")).toEqual(["T20"]);
    expect(suggestCheckout(180, 3, "single")).toEqual(["T20", "T20", "T20"]);
    expect(suggestCheckout(1, 3, "single")).toEqual(["1"]);
    expect(suggestCheckout(181, 3, "single")).toBeNull();
  });
});
