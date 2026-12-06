import { describe, expect, it } from "vitest";
import { authErrorMessage } from "../auth.js";

describe("authErrorMessage", () => {
  it("traduz erros conhecidos do Firebase", () => {
    expect(authErrorMessage({ code: "auth/invalid-credential" })).toBe("E-mail ou senha incorretos.");
    expect(authErrorMessage({ code: "auth/email-already-in-use" })).toMatch(/Já existe/);
    expect(authErrorMessage({ code: "auth/weak-password" })).toMatch(/6 caracteres/);
  });

  it("tem mensagem padrão para o resto", () => {
    expect(authErrorMessage(new Error("x"))).toMatch(/Tente de novo/);
    expect(authErrorMessage(undefined)).toMatch(/Tente de novo/);
  });
});
