import { useEffect, useRef, useState } from "react";
import {
  createRecaptchaVerifier,
  sendPhoneCode,
  confirmPhoneCode,
} from "../lib/auth.js";
import { Card, Button, Field, Input } from "./ui/primitives.jsx";

export default function Auth({ onSignIn, onSignUp }) {
  const [mode, setMode] = useState("phone"); // "phone" | "email"
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailMode, setEmailMode] = useState("signin");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recaptchaRef = useRef(null);
  const verifierRef = useRef(null);

  useEffect(() => {
    if (mode !== "phone") return undefined;
    let cancelled = false;
    (async () => {
      try {
        const verifier = await createRecaptchaVerifier("recaptcha-container", "invisible");
        if (!cancelled) verifierRef.current = verifier;
      } catch (err) {
        if (!cancelled) setError(err?.message || "Falha ao inicializar o reCAPTCHA.");
      }
    })();
    return () => {
      cancelled = true;
      try {
        verifierRef.current?.clear?.();
      } catch {
        /* noop */
      }
      verifierRef.current = null;
    };
  }, [mode]);

  const sendCode = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await sendPhoneCode(phone.trim(), verifierRef.current);
      setConfirmation(result);
    } catch (err) {
      setError(err?.message || "Não consegui enviar o código.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await confirmPhoneCode(confirmation, code.trim());
      // o estado de auth é atualizado pelo watchAuth do provider
    } catch (err) {
      setError(err?.message || "Código inválido.");
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (emailMode === "signin") await onSignIn(email, password);
      else await onSignUp(email, password);
    } catch (err) {
      setError(err?.message || "Falha na autenticação.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <Card className="w-full max-w-sm">
        <h1 className="text-xl font-extrabold text-primary-dark">Clézio · Secretário de Bolso</h1>
        <p className="mt-1 text-xs text-slate-500">
          {mode === "phone"
            ? "Entre com seu telefone para sincronizar seus dados."
            : emailMode === "signin"
              ? "Entre com sua conta."
              : "Crie sua conta."}
        </p>

        {mode === "phone" ? (
          <>
            <div id="recaptcha-container" ref={recaptchaRef} className="mt-2" />
            {!confirmation ? (
              <form className="mt-4 space-y-3" onSubmit={sendCode}>
                <Field label="Telefone (com DDI, ex.: +55 11 99999-9999)" htmlFor="phone">
                  <Input id="phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
                </Field>
                {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
                <Button type="submit" className="w-full" disabled={busy || !phone.trim()}>
                  {busy ? "Enviando…" : "Enviar código"}
                </Button>
              </form>
            ) : (
              <form className="mt-4 space-y-3" onSubmit={verifyCode}>
                <Field label="Código recebido por SMS" htmlFor="code">
                  <Input id="code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required />
                </Field>
                {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
                <Button type="submit" className="w-full" disabled={busy || !code.trim()}>
                  {busy ? "Verificando…" : "Confirmar"}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onClick={() => setConfirmation(null)}>
                  Trocar número
                </Button>
              </form>
            )}
          </>
        ) : (
          <form className="mt-4 space-y-3" onSubmit={submitEmail}>
            <Field label="E-mail" htmlFor="email">
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Senha" htmlFor="password">
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </Field>
            {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Aguarde…" : emailMode === "signin" ? "Entrar" : "Criar conta"}
            </Button>
          </form>
        )}

        <div className="mt-3 flex items-center justify-between text-xs">
          <button
            type="button"
            className="font-semibold text-primary hover:underline"
            onClick={() => {
              setMode(mode === "phone" ? "email" : "phone");
              setError("");
            }}
          >
            {mode === "phone" ? "Usar e-mail/senha" : "Usar telefone"}
          </button>
          {mode === "email" ? (
            <button
              type="button"
              className="font-semibold text-primary hover:underline"
              onClick={() => setEmailMode(emailMode === "signin" ? "signup" : "signin")}
            >
              {emailMode === "signin" ? "Criar conta" : "Já tenho conta"}
            </button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
