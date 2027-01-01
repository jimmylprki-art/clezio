import { useEffect, useState } from "react";
import { Check, KeyRound, LayoutGrid, Type } from "lucide-react";
import { checkPin, disableFace, enableFace, faceAvailable, faceEnabled, makePin, validPin } from "../lib/pin.js";
import { setUnlocked } from "../lib/lockSession.js";
import { HIDEABLE_PARTS } from "../lib/tabs.js";
import { useFinance } from "../state/financeContext.js";
import { Button, Field, Input } from "./ui/primitives.jsx";

const digits = (value) => value.replace(/\D/g, "").slice(0, 8);

function Box({ icon: Icon, title, children }) {
  return (
    <section className="space-y-3 rounded-2xl bg-slate-50 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
        <Icon className="size-3.5" /> {title}
      </p>
      {children}
    </section>
  );
}

function CheckRow({ label, checked, onChange, disabled }) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3 text-sm font-semibold text-slate-700">
      {label}
      <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** Nome do app, tamanho das letras, partes escondidas e senha. */
export default function AppSettings() {
  const { settings, actions } = useFinance();
  const [name, setName] = useState(settings.appName || "");
  const hidden = settings.hiddenParts ?? [];
  const savedName = name.trim() === (settings.appName || "");

  return (
    <>
      <Box icon={Type} title="Nome e tamanho">
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            actions.setSettings({ appName: name.replace(/\s+/g, " ").trim() });
          }}
        >
          <Field label="Nome do app" htmlFor="app-name" className="flex-1">
            <Input id="app-name" value={name} maxLength={24} placeholder="Clézio" onChange={(event) => setName(event.target.value)} />
          </Field>
          <Button type="submit" className="shrink-0" disabled={savedName}>
            Salvar
          </Button>
        </form>
        <p className="text-xs text-slate-500">Muda dentro do app. O nome embaixo do ícone é escolhido ao adicionar à tela inicial.</p>
        <CheckRow label="Letras e ícones maiores" checked={Boolean(settings.bigText)} onChange={(bigText) => actions.setSettings({ bigText })} />
      </Box>

      <Box icon={LayoutGrid} title="Mostrar no app">
        {HIDEABLE_PARTS.map((part) => (
          <CheckRow
            key={part.id}
            label={part.label}
            checked={!hidden.includes(part.id)}
            onChange={(show) => actions.setSettings({ hiddenParts: show ? hidden.filter((id) => id !== part.id) : [...hidden, part.id] })}
          />
        ))}
        <p className="text-xs text-slate-500">Esconder não apaga nada. As partes do Início se escolhem no próprio Início.</p>
      </Box>

      <PinBox />
    </>
  );
}

function PinBox() {
  const { settings, user, actions } = useFinance();
  const owner = user?.uid ?? "local";
  const [mode, setMode] = useState(null); // "create" | "change" | "remove"
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [canFace, setCanFace] = useState(false);
  const [face, setFace] = useState(() => faceEnabled(owner));

  useEffect(() => {
    let alive = true;
    faceAvailable().then((value) => alive && setCanFace(value));
    return () => {
      alive = false;
    };
  }, []);

  const start = (value) => {
    setMode(value);
    setCurrent("");
    setNext("");
    setAgain("");
    setMessage("");
  };

  const submit = async (event) => {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    try {
      if (mode !== "create" && !(await checkPin(current, settings.pin))) throw new Error("A senha atual está errada.");
      if (mode === "remove") {
        disableFace(owner);
        setFace(false);
        actions.setSettings({ pin: null, lockOnOpen: false });
      } else {
        if (!validPin(next)) throw new Error("A senha precisa ter de 4 a 8 números.");
        if (next !== again) throw new Error("As duas senhas não são iguais.");
        actions.setSettings({ pin: await makePin(next) });
      }
      start(null);
      setMessage(mode === "remove" ? "Senha removida." : "Senha salva.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleFace = async (on) => {
    setMessage("");
    if (!on) {
      disableFace(owner);
      setFace(false);
      return;
    }
    try {
      await enableFace(owner, user?.email);
      setFace(true);
    } catch {
      setMessage("O aparelho não confirmou o rosto ou a digital.");
    }
  };

  const field = (label, value, set) => (
    <Field label={label}>
      <Input type="password" inputMode="numeric" autoComplete="off" value={value} onChange={(event) => set(digits(event.target.value))} />
    </Field>
  );

  return (
    <Box icon={KeyRound} title="Senha do app">
      <p className="text-xs leading-relaxed text-slate-500">
        Números, de 4 a 8. Protege a tela se alguém pegar o celular e libera a baixa sem comprovante ou sem nota fiscal. Se esquecer, saia da conta e entre com o e-mail.
      </p>
      {mode ? (
        <form onSubmit={submit} className="space-y-3">
          {mode !== "create" ? field("Senha atual", current, setCurrent) : null}
          {mode !== "remove" ? field("Senha nova", next, setNext) : null}
          {mode !== "remove" ? field("Repita a senha nova", again, setAgain) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant={mode === "remove" ? "danger" : "primary"} disabled={busy}>
              <Check className="size-3.5" /> {mode === "remove" ? "Remover senha" : "Salvar senha"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => start(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : settings.pin ? (
        <>
          <CheckRow
            label="Pedir a senha ao abrir"
            checked={Boolean(settings.lockOnOpen)}
            onChange={(lockOnOpen) => {
              // Quem acabou de ligar já está dentro: só tranca na próxima vez.
              setUnlocked(true);
              actions.setSettings({ lockOnOpen });
            }}
          />
          {canFace && settings.lockOnOpen ? <CheckRow label="Aceitar rosto ou digital neste aparelho" checked={face} onChange={toggleFace} /> : null}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => start("change")}>
              Trocar senha
            </Button>
            <Button size="sm" variant="ghost" onClick={() => start("remove")}>
              Remover
            </Button>
          </div>
        </>
      ) : (
        <Button size="sm" onClick={() => start("create")}>
          Criar senha
        </Button>
      )}
      {message ? <p role="status" className="text-xs font-semibold text-primary">{message}</p> : null}
    </Box>
  );
}
