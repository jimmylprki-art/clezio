import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Lock, ScanFace } from "lucide-react";
import { checkPin, faceEnabled, unlockWithFace } from "../lib/pin.js";
import { isUnlocked, onUnlockChange, setUnlocked } from "../lib/lockSession.js";
import { useFinance } from "../state/financeContext.js";
import { Button, Input } from "./ui/primitives.jsx";

/** Fora do app por mais que isto, pede a senha de novo. A câmera e a galeria não chegam a isso. */
const RELOCK_MS = 2 * 60_000;

/** Trava de tela: cobre o app sem desmontar, para não perder o que estava sendo preenchido. */
export default function LockGate({ children }) {
  const { settings, user, actions } = useFinance();
  const active = Boolean(settings.lockOnOpen && settings.pin);
  const open = useSyncExternalStore(onUnlockChange, isUnlocked);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const leftAt = useRef(0);
  const owner = user?.uid ?? "local";
  const locked = active && !open;

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leftAt.current = Date.now();
      else if (leftAt.current && Date.now() - leftAt.current > RELOCK_MS) {
        setUnlocked(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const release = () => {
    setUnlocked(true);
    setPin("");
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      if (await checkPin(pin, settings.pin)) release();
      else {
        setError("Senha errada.");
        setPin("");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const face = async () => {
    setError("");
    try {
      if (await unlockWithFace(owner)) release();
    } catch {
      setError("O aparelho não confirmou. Use a senha.");
    }
  };

  return (
    <>
      <div inert={locked} aria-hidden={locked || undefined}>
        {children}
      </div>
      {locked ? (
        <div role="dialog" aria-modal="true" aria-label="App bloqueado" className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-surface p-6">
          <form onSubmit={submit} className="w-full max-w-xs space-y-4 text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-white">
              <Lock className="size-6" aria-hidden />
            </span>
            <p className="text-lg font-bold text-primary-dark">{settings.appName || "Clézio"} bloqueado</p>
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              aria-label="Senha do app"
              placeholder="Senha do app"
              className="text-center"
              value={pin}
              maxLength={8}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            />
            {error ? <p role="alert" className="text-xs font-semibold text-red-600">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={busy || pin.length < 4}>
              Entrar
            </Button>
            {faceEnabled(owner) ? (
              <Button variant="secondary" className="w-full" onClick={face}>
                <ScanFace className="size-4" /> Usar rosto ou digital
              </Button>
            ) : null}
            {user ? (
              <button type="button" className="text-xs font-semibold text-slate-500 underline" onClick={() => actions.signOut()}>
                Esqueci: sair e entrar com o e-mail
              </button>
            ) : null}
          </form>
        </div>
      ) : null}
    </>
  );
}
