import { useState } from "react";
import { BellRing, Check, Eye, EyeOff, RefreshCw, ShieldCheck, Sparkles, Volume2, Wallet } from "lucide-react";
import { backend } from "../lib/persistence.js";
import { isAiEnabled, usesProxy } from "../lib/ai.js";
import { brl, parseMoney } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { Badge, Button, Field, Input, Modal } from "./ui/primitives.jsx";

export default function Preferences({ open, onClose }) {
  const { settings, actions, sync } = useFinance();
  const [income, setIncome] = useState(settings.income ? String(settings.income) : "");
  const [confirmReset, setConfirmReset] = useState(false);
  const [saved, setSaved] = useState(false);

  const saveIncome = (event) => {
    event.preventDefault();
    const value = parseMoney(income) ?? 0;
    actions.setSettings({ income: value });
    setSaved(true);
  };

  return (
    <Modal open={open} title="Preferências" onClose={onClose}>
      <form onSubmit={saveIncome}>
        <Field label="Renda mensal (R$)" htmlFor="pref-income">
          <div className="flex gap-2">
            <Input
              id="pref-income"
              inputMode="decimal"
              value={income}
              placeholder="5.200,00"
              onChange={(event) => {
                setIncome(event.target.value);
                setSaved(false);
              }}
            />
            <Button type="submit" size="md" className="shrink-0">
              {saved ? <Check className="size-4" /> : null} {saved ? "Salvo" : "Salvar"}
            </Button>
          </div>
        </Field>
        <p className="mt-1 text-[11px] text-slate-400">
          Usada no termômetro 50/30/20{settings.income > 0 ? ` · atual: ${brl(settings.income)}` : ""}.
        </p>
      </form>

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <Toggle
          icon={BellRing}
          title="Alarmes de vencimento"
          description="Bipe e notificação em 10, 7 e 1 dia antes e no vencimento."
          checked={settings.alertsEnabled}
          onChange={(value) => actions.setSettings({ alertsEnabled: value })}
        />
        <Toggle
          icon={settings.privacyMode ? EyeOff : Eye}
          title="Modo privacidade"
          description="Desfoca todos os valores até você passar o dedo/mouse."
          checked={settings.privacyMode}
          onChange={() => actions.togglePrivacy()}
        />
      </div>

      <div className="rounded-2xl bg-slate-50 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
          <ShieldCheck className="size-3.5" /> Onde os dados ficam
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          {backend === "firestore"
            ? `Sincronizado na nuvem com a sua conta, em tempo real${sync.status === "online" ? "" : ` (${sync.status})`}.`
            : "Só neste aparelho e navegador. Com a nuvem ligada, os dados aparecem em qualquer dispositivo em que você entrar."}
        </p>
        <p className="mt-2">
          <Badge tone={backend === "firestore" ? (sync.status === "online" ? "success" : "warn") : "neutral"}>
            {backend === "firestore" ? `nuvem · ${sync.status}` : "local"}
          </Badge>
        </p>
      </div>

      <div className="rounded-2xl bg-slate-50 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
          <Sparkles className="size-3.5" /> Assistente de IA
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          {isAiEnabled
            ? usesProxy
              ? "Online, por um servidor seguro: as chaves da IA não ficam no app. Se a IA não responder, o Clézio responde com os seus números."
              : "Online com chave configurada neste app."
            : "Modo local: o Clézio responde com os seus próprios números, sem internet."}
        </p>
        <p className="mt-2">
          <Badge tone={isAiEnabled ? "success" : "neutral"}>{isAiEnabled ? "online" : "local"}</Badge>
        </p>
      </div>

      <div className="flex items-start gap-2">
        <Volume2 className="mt-0.5 size-4 shrink-0 text-slate-400" />
        <p className="flex-1 text-[11px] text-slate-500">
          Os alarmes tocam com o app aberto. No celular com o app instalado, chegam também como notificação.
        </p>
      </div>

      <div className="rounded-2xl border border-dashed border-red-200 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <RefreshCw className="size-3.5" /> Reiniciar dados
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          Volta para os dados de exemplo. Apaga os lançamentos, boletos e cadastros feitos neste aparelho.
        </p>
        {confirmReset ? (
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                actions.resetDemo();
                setConfirmReset(false);
                onClose();
              }}
            >
              Confirmar reinício
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => setConfirmReset(true)}>
            <Wallet className="size-3.5" /> Reiniciar
          </Button>
        )}
      </div>
    </Modal>
  );
}

function Toggle({ icon: Icon, title, description, checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-2xl px-1 py-2 text-left transition hover:bg-slate-50"
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${checked ? "bg-primary/10 text-primary" : "bg-slate-100 text-slate-400"}`}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-primary-dark">{title}</span>
        <span className="block text-[11px] text-slate-500">{description}</span>
      </span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? "bg-primary" : "bg-slate-300"}`}
        aria-hidden
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${checked ? "left-[1.125rem]" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}
