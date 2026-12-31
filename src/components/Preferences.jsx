import { useEffect, useState } from "react";
import { BellRing, Check, Copy, Eye, EyeOff, Inbox, LogOut, RefreshCw, ShieldCheck, Sparkles, UserRound, Volume2, Wallet } from "lucide-react";
import { backend } from "../lib/persistence.js";
import { exactAlarmStatus, isNativeApp, openExactAlarmSettings } from "../lib/nativeAlarms.js";
import { disablePush, enablePush, pushAvailability, pushEnabled, syncPushAlarms, testPush } from "../lib/pushClient.js";
import { isAiEnabled, usesProxy } from "../lib/ai.js";
import { brl, parseMoney } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { Badge, Button, Field, Input, Modal, MoneyInput } from "./ui/primitives.jsx";
import AppSettings from "./AppSettings.jsx";
import { moneyText } from "../lib/moneyMask.js";

export default function Preferences({ open, onClose }) {
  const { settings, actions, sync, user } = useFinance();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [income, setIncome] = useState(moneyText(settings.income));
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
      {user ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-3 py-2.5">
          <p className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
            <UserRound className="size-4 shrink-0 text-primary" />
            <span className="truncate">{user.email}</span>
          </p>
          {confirmSignOut ? (
            <div className="flex shrink-0 gap-1">
              <Button size="sm" variant="ghost" onClick={() => setConfirmSignOut(false)}>
                Cancelar
              </Button>
              <Button size="sm" variant="danger" onClick={() => actions.signOut()}>
                Sair
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="secondary" className="shrink-0" onClick={() => setConfirmSignOut(true)}>
              <LogOut className="size-3.5" /> Sair da conta
            </Button>
          )}
        </div>
      ) : null}
      <form onSubmit={saveIncome}>
        <Field label="Renda mensal (R$)" htmlFor="pref-income">
          <div className="flex gap-2">
            <MoneyInput
              id="pref-income"
              value={income}
              placeholder="5.200,00"
              onChange={(value) => {
                setIncome(value);
                setSaved(false);
              }}
            />
            <Button type="submit" size="md" className="shrink-0">
              {saved ? <Check className="size-4" /> : null} {saved ? "Salvo" : "Salvar"}
            </Button>
          </div>
        </Field>
        <p className="mt-1 text-xs text-slate-500">
          Usada no termômetro 50/30/20{settings.income > 0 ? ` · atual: ${brl(settings.income)}` : ""}.
        </p>
      </form>

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <Toggle
          icon={BellRing}
          title="Alarmes de vencimento"
          description={
            isNativeApp()
              ? "A partir da hora em que você lançou a conta (entre 08:00 e 20:00), mesmo com a tela desligada: 10, 7 e 1 dia antes; no vencimento e em atraso repete a cada 2 horas, com som de despertador."
              : "Contas: 10, 7 e 1 dia antes e no vencimento. Compromissos: 3 dias antes, 1 dia antes e no dia (com o app aberto)."
          }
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
      <AppSettings />
      <ExactAlarmHint />
      <PushAlarms />

      <div className="rounded-2xl bg-slate-50 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
          <ShieldCheck className="size-3.5" /> Onde os dados ficam
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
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
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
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

      <ExternalSection />

      <div className="rounded-2xl border border-dashed border-red-200 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <RefreshCw className="size-3.5" /> Reiniciar dados
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Apaga todos os boletos, gastos, cartões e cadastros desta conta, em todos os aparelhos. Não dá para desfazer.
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
              Apagar tudo desta conta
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
      <p className="text-center text-xs text-slate-500">
        Versão {typeof __APP_BUILD__ === "undefined" ? "dev" : __APP_BUILD__}
      </p>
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
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${checked ? "bg-primary/10 text-primary" : "bg-slate-100 text-slate-500"}`}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-primary-dark">{title}</span>
        <span className="block text-xs text-slate-500">{description}</span>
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

/** Lançamentos externos: chave do dono, link do funcionário e status da sincronização. */
function ExternalSection() {
  const { external, user } = useFinance();
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [url, setUrl] = useState(external.config.url);
  const [ownerKey, setOwnerKey] = useState(external.config.ownerKey);
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const dirty = url !== external.config.url || ownerKey !== external.config.ownerKey;
  const { status } = external;

  const copyLink = async () => {
    setMessage("");
    try {
      const value = await external.getLink();
      setLink(value);
      if (navigator.share) {
        await navigator.share({ title: "Lançar conta · Clézio", url: value }).catch(() => {});
      } else {
        await navigator.clipboard.writeText(value);
        setMessage("Link copiado. Mande para quem vai lançar as contas.");
      }
    } catch {
      setMessage("Não consegui buscar o link. Confira o endereço e a chave.");
    }
  };

  const rotate = async () => {
    setConfirmRotate(false);
    setMessage("");
    try {
      setLink(await external.rotateLink());
      setMessage("Link trocado. O antigo não funciona mais — mande o novo para quem lança as contas.");
    } catch {
      setMessage("Não consegui trocar o link agora.");
    }
  };

  const fields = (
    <>
      <Field label="Endereço do servidor" htmlFor="ext-url">
        <Input id="ext-url" inputMode="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://clezio-ia….workers.dev" />
      </Field>
      <Field label="Chave do dono" htmlFor="ext-key" hint="Só para usar sem login. Logado, a sua conta já tem o próprio link.">
        <Input id="ext-key" type="password" autoComplete="off" value={ownerKey} onChange={(event) => setOwnerKey(event.target.value)} />
      </Field>
    </>
  );

  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
        <Inbox className="size-3.5" /> Lançamentos externos
      </p>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        Cada conta tem o seu link: quem você escolher lança contas de fornecedores e da equipe por ele, elas chegam aqui sozinhas
        como "a pagar", e o link mostra o que você já pagou. Quem tem o link vê só os lançamentos feitos por ele (valores e status).
      </p>
      <form
        className="mt-2 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          external.saveConfig({ url, ownerKey });
          setMessage("Salvo.");
          setTimeout(() => setMessage(""), 2500);
        }}
      >
        {user ? (
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer font-semibold">Avançado</summary>
            <div className="mt-2 space-y-2">{fields}</div>
          </details>
        ) : (
          fields
        )}
        {dirty ? (
          <Button type="submit" size="sm" className="w-full">
            Salvar
          </Button>
        ) : null}
      </form>

      {external.configured ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" onClick={() => external.syncNow()}>
              <RefreshCw className="size-3.5" /> Buscar agora
            </Button>
            <Button size="sm" onClick={copyLink}>
              <Copy className="size-3.5" /> Link do funcionário
            </Button>
          </div>
          {user ? (
            <div className="mt-2 flex items-center justify-end gap-2">
              {confirmRotate ? (
                <>
                  <span className="text-xs text-slate-500">O link antigo para de funcionar.</span>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmRotate(false)}>
                    Cancelar
                  </Button>
                  <Button size="sm" variant="danger" onClick={rotate}>
                    Trocar
                  </Button>
                </>
              ) : (
                <button type="button" className="text-xs font-semibold text-slate-500 hover:text-primary" onClick={() => setConfirmRotate(true)}>
                  Trocar link (se vazou)
                </button>
              )}
            </div>
          ) : null}
          <p className="mt-2 text-xs text-slate-500">
            {status.error
              ? status.error
              : status.lastSync
                ? `Última busca ${new Date(status.lastSync).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}${status.imported ? ` · ${status.imported} novo(s)` : ""}`
                : "Ainda não buscou."}
            {status.pending ? ` · ${status.pending} status aguardando envio` : ""}
          </p>
        </>
      ) : null}
      {link ? <p className="mt-1 text-xs break-all text-primary">{link}</p> : null}
      {message ? <p className="mt-1 text-xs font-semibold text-emerald-700">{message}</p> : null}
    </div>
  );
}


/** Android 12+: sem "alarmes exatos" o aviso pode atrasar alguns minutos. */
function ExactAlarmHint() {
  const [status, setStatus] = useState("granted");
  useEffect(() => {
    let alive = true;
    exactAlarmStatus().then((value) => alive && setStatus(value));
    return () => {
      alive = false;
    };
  }, []);
  if (!isNativeApp() || status === "granted") return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50 px-3 py-2.5 ring-1 ring-amber-200">
      <p className="text-xs text-amber-800">Para tocar no horário certo, permita "Alarmes e lembretes" para o Clézio.</p>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={openExactAlarmSettings}>
        Permitir
      </Button>
    </div>
  );
}

/** Navegador / Tela de Início: alarmes por push, com a tela desligada. */
function PushAlarms() {
  const { user, bills, people, receivables, events, settings } = useFinance();
  const [on, setOn] = useState(pushEnabled());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (isNativeApp() || !user) return null;
  const availability = pushAvailability();

  const run = async (task, done) => {
    setBusy(true);
    setMessage("");
    try {
      await task();
      setMessage(done);
    } catch (error) {
      setMessage(error?.message || "Não deu certo. Tente de novo.");
    } finally {
      setBusy(false);
      setOn(pushEnabled());
    }
  };

  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
        <BellRing className="size-3.5" /> Alarme com a tela desligada
      </p>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        {availability === "needs-home-screen"
          ? "No iPhone: toque em Compartilhar → Adicionar à Tela de Início, abra o Clézio pelo ícone e volte aqui."
          : availability === "denied"
            ? "As notificações estão bloqueadas para este site. Libere nas configurações do navegador e tente de novo."
            : availability === "unsupported"
              ? "Este navegador não recebe alarmes por push. Use o Chrome no Android ou o Clézio na Tela de Início do iPhone."
              : on
                ? "Ligado neste aparelho: o servidor manda o alarme a partir da hora em que a conta foi lançada, entre 08:00 e 20:00 (repete a cada 2 horas no vencimento e em atraso), mesmo com o app fechado."
                : "Receba os alarmes a partir da hora em que lançou a conta, mesmo com o app fechado e a tela desligada."}
      </p>
      {availability === "ready" ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {on ? (
            <>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(testPush, "Teste enviado. Deve chegar em alguns segundos.")}>
                <Volume2 className="size-3.5" /> Testar
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(disablePush, "Alarmes desligados neste aparelho.")}>
                Desligar
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await enablePush();
                  await syncPushAlarms(settings.alertsEnabled ? { bills, people, receivables, events } : { bills: [], people: [] });
                }, "Alarmes ligados neste aparelho.")
              }
            >
              <BellRing className="size-3.5" /> Ativar alarmes neste aparelho
            </Button>
          )}
        </div>
      ) : null}
      {message ? <p className="mt-2 text-xs font-semibold text-primary">{message}</p> : null}
    </div>
  );
}
