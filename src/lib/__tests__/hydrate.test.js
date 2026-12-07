import { describe, expect, it } from "vitest";
import { hydrate } from "../../state/initialState.js";

describe("hydrate", () => {
  it("campo faltando na conta vira lista vazia, nunca dado de exemplo", () => {
    const state = hydrate({ settings: {} });
    expect(state.bills).toEqual([]);
    expect(state.cards).toEqual([]);
    expect(state.expenses).toEqual([]);
  });
});
