import { describe, expect, it } from "vitest";
import { DEVICE_KEYS, clearDeviceData, localSeedFor } from "../persistence.js";

describe("dados do aparelho e contas", () => {
  it("só leva para a conta dados sem dono ou da própria conta", () => {
    const local = { bills: [1] };
    expect(localSeedFor("a", local, null)).toBe(local);
    expect(localSeedFor("a", local, "a")).toBe(local);
    expect(localSeedFor("b", local, "a")).toBeNull();
    expect(localSeedFor("a", null, null)).toBeNull();
  });

  it("ao sair apaga dados, conversa da IA e chave do link", () => {
    const store = new Map(DEVICE_KEYS.map((key) => [key, "x"]));
    store.set("outra.coisa", "fica");
    clearDeviceData({ removeItem: (key) => store.delete(key) });
    expect([...store.keys()]).toEqual(["outra.coisa"]);
    expect(DEVICE_KEYS).toEqual(expect.arrayContaining(["clezio.state.v1", "ai.chat.cache", "clezio.external.v1"]));
  });
});
