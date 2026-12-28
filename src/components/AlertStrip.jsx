import { useState } from "react";
import { ArrowRight, BellRing, BellOff, Volume2 } from "lucide-react";
import {
  notificationPermission,
  playAlarmTone,
  requestNotificationPermission,
} from "../lib/alarm.js";
import { dueLabel } from "../lib/format.js";
import { enablePush, pushAvailability, syncPushAlarms } from "../lib/pushClient.js";
import { useFinance } from "../state/financeContext.js";
import { Badge, Button, Money } from "./ui/primitives.jsx";

/**
 * Faixa de alarmes: o boleto com baixa parcial nunca "desaparece" daqui — só
 * sai quando o saldo zera. `alerts` já vem ordenado por urgência.
 */
export default function AlertStrip({ onOpenBills }) {
  const { alerts, settings, user, bills, people, receivables, events } = useFinance();
  const [permission, setPermission] = useState(notificationPermission());

  if (!alerts.length) return null;

  const visible = alerts.slice(0, 2);
  const hidden = alerts.length - visible.length;
  const hasOverdue = alerts.some((entry) => entry.days < 0);

  return (
    <section className="rounded-3xl bg-amber-50 p-4 ring-1 ring-amber-200 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-[15px] font-bold text-amber-900">
          <BellRing className="size-4 shrink-0 text-amber-600" aria-hidden />
          <span className="truncate">{hasOverdue ? "Tem boleto vencido" : "Alarme de vencimento"}</span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="subtle" onClick={playAlarmTone}>
            <Volume2 className="size-3.5" /> <span className="hidden sm:inline">Testar</span>
          </Button>
          {permission === "default" ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                // Logado e com push: liga o alarme com a tela desligada; senão, só a permissão.
                if (user && pushAvailability() === "ready") {
                  try {
                    await enablePush();
                    await syncPushAlarms({ bills, people, receivables, events });
                  } catch {
                    /* cai na permissão simples */
                  }
                }
                setPermission(await requestNotificationPermission());
              }}
            >
              Ativar avisos
            </Button>
          ) : permission === "denied" ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
              <BellOff className="size-3" /> <span className="hidden sm:inline">bloqueado</span>
            </span>
          ) : null}
        </div>
      </div>
      <p className="mt-1 text-xs text-amber-700">
        {settings.alertsEnabled
          ? "Avisos 10, 7 e 1 dia antes e no vencimento, até quitar o saldo."
          : "Alarmes desligados nas preferências."}
      </p>

      <ul className="mt-3 space-y-2">
        {visible.map(({ bill, days }) => (
          <li
            key={bill.id}
            className={`flex items-center justify-between gap-3 rounded-2xl px-3 py-2 ${days <= 0 ? "bg-red-50 ring-1 ring-red-300" : "bg-white/80"}`}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-primary-dark">{bill.creditor}</p>
              <p className="text-[11px] text-slate-500">
                {dueLabel(bill.dueDate)} · {bill.category}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={days < 0 ? "danger" : days === 0 ? "warn" : "sky"}>
                {days < 0 ? `${-days}d atrás` : days === 0 ? "hoje" : `${days}d`}
              </Badge>
              <Money
                value={Math.max(0, Number(bill.totalAmount) - Number(bill.paidAmount))}
                className="text-sm font-bold text-primary-dark"
              />
            </div>
          </li>
        ))}
      </ul>

      {hidden > 0 || alerts.length > 0 ? (
        <button
          type="button"
          onClick={onOpenBills}
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 hover:text-amber-900"
        >
          {hidden > 0 ? `+${hidden} outro(s) boletos` : "Ver boletos"}
          <ArrowRight className="size-3" />
        </button>
      ) : null}
    </section>
  );
}
