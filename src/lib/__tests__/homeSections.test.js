import { describe, expect, it } from "vitest";
import { HOME_SECTIONS, normalizeHomeHidden, toggleHomeSection } from "../homeSections.js";

describe("homeSections", () => {
  it("normaliza: ignora lixo, ids desconhecidos e repetidos", () => {
    expect(normalizeHomeHidden(undefined)).toEqual([]);
    expect(normalizeHomeHidden("cards")).toEqual([]);
    expect(normalizeHomeHidden(["cards", "x", "cards", "ask"])).toEqual(["cards", "ask"]);
  });

  it("alterna uma parte", () => {
    expect(toggleHomeSection([], "cards")).toEqual(["cards"]);
    expect(toggleHomeSection(["cards", "ask"], "cards")).toEqual(["ask"]);
  });

  it("tem ids únicos", () => {
    const ids = HOME_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
