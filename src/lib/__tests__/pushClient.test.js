import { describe, expect, it, vi } from "vitest";
import { pushErrorMessage, subscribeDevice } from "../pushClient.js";

const abort = () => Object.assign(new Error("Registration failed - push service error"), { name: "AbortError" });

describe("inscrição do alarme por push", () => {
  it("tenta de novo quando o serviço de avisos falha uma vez", async () => {
    const subscribe = vi.fn().mockRejectedValueOnce(abort()).mockResolvedValueOnce({ endpoint: "x" });
    expect(await subscribeDevice({ getSubscription: async () => null, subscribe }, new Uint8Array(65), 0)).toEqual({ endpoint: "x" });
    expect(subscribe).toHaveBeenCalledTimes(2);
  });
  it("se falhar de novo, explica em português o que fazer", async () => {
    const manager = { getSubscription: async () => null, subscribe: vi.fn(async () => Promise.reject(abort())) };
    await expect(subscribeDevice(manager, new Uint8Array(65), 0)).rejects.toThrow(/Chrome atualizado/);
    expect(pushErrorMessage(abort(), { brave: true })).toMatch(/Brave/);
  });
  it("não repete a inscrição que já existe", async () => {
    const subscribe = vi.fn();
    expect(await subscribeDevice({ getSubscription: async () => ({ endpoint: "y" }), subscribe }, null, 0)).toEqual({ endpoint: "y" });
    expect(subscribe).not.toHaveBeenCalled();
  });
});
