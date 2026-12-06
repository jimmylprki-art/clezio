import { useState } from "react";
import { Wallet } from "lucide-react";
import { authErrorMessage, sendPasswordReset } from "../lib/auth.js";
import { Button, Card, Field, Input } from "./ui/primitives.jsx";

/** Entrada e cadastro só por e-mail e senha. */
export default function Auth({ onSignIn, onSignUp }) {
  const [mode, setMode] = useState("signin"); // "signin" | "signup" | "reset"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setNotice("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const address = email.trim();
      if (mode === "reset") {
        await sendPasswordReset(address);
        setNotice("Se houver conta com este e-mail, enviamos um link para criar uma senha nova.");
      } else if (mode === "signin") {
        await onSignIn(address, password);
      } else {
        await onSignUp(address, password);
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const titles = {
    signin: ["Entrar", "Use o e-mail e a senha da sua conta."],
    signup: ["Criar conta", "Cadastre um e-mail e uma senha (mínimo 8 caracteres)."],
    reset: ["Esqueci a senha", "Enviamos um link para o seu e-mail."],
  };
  const [title, subtitle] = titles[mode];

  return (
    <div className="grid min-h-dvh place-items-center bg-surface p-4">
      <Card className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary text-white">
            <Wallet className="size-6" aria-hidden />
          </span>
          <p className="mt-3 text-lg font-extrabold text-primary-dark">Clézio</p>
          <h1 className="mt-4 text-[15px] font-bold text-primary-dark">{title}</h1>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>

        <form className="mt-5 space-y-3" onSubmit={submit}>
          <Field label="E-mail" htmlFor="email">
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          {mode !== "reset" ? (
            <Field label="Senha" htmlFor="password">
              <Input
                id="password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "signup" ? 8 : 6}
              />
            </Field>
          ) : null}
          {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
          {notice ? <p className="text-xs font-medium text-emerald-700">{notice}</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Aguarde…" : mode === "signin" ? "Entrar" : mode === "signup" ? "Criar conta" : "Enviar link"}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs">
          {mode === "signin" ? (
            <>
              <button type="button" className="font-semibold text-slate-500 hover:text-primary" onClick={() => switchMode("reset")}>
                Esqueci a senha
              </button>
              <button type="button" className="font-semibold text-primary hover:underline" onClick={() => switchMode("signup")}>
                Criar conta
              </button>
            </>
          ) : (
            <button type="button" className="mx-auto font-semibold text-primary hover:underline" onClick={() => switchMode("signin")}>
              Já tenho conta · Entrar
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
