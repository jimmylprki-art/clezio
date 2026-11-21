import { useState } from "react";
import { ArrowRight, BellRing, BellOff, Volume2 } from "lucide-react";
import {
  notificationPermission,
  playAlarmTone,
  requestNotificationPermission,
} from "../lib/alarm.js";
import { dueLabel } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { Badge, Button, Money } from "./ui/primitives.jsx";

/**
 * Faixa de alarmes: o boleto com baixa parcial nunca "desaparece" daqui — só
 * sai quando o saldo zera. `alerts` já vem ordenado por urgência.
 */
export default function AlertStrip({ onOpenBills }) {
  const { alerts, settings } = useFinance();
  const [permission, setPermission] = useState(notificationPermission());

  if (!alerts.length) return null;

  const visible = alerts.slice(0, 2);
  const hidden = alerts.length - visible.length;
  const hasOverdue = alerts.some((entry) => entry.days < 0);

  return (
    <section className="rounded-3xl border border-amber-200 bg-amber-50/90 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <BellRing className="mt-0.5 size-5 text-amber-600" aria-hidden />
          <div>
            <p className="text-sm font-bold text-amber-900">
              {hasOverdue ? "Tem boleto vencido" : "Alarme de vencimento"}
            </p>
            <p className="text-[11px] text-amber-700">
              {settings.alertsEnabled
                ? "Avisos em 10, 7 e 1 dia antes e no dia do vencimento — até quitar o saldo."
                : "Alarmes desligados nas preferências."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="subtle" onClick={playAlarmTone}>
            <Volume2 className="size-3.5" /> Testar
          </Button>
          {permission === "default" ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => setPermission(await requestNotificationPermission())}
            >
              Ativar avisos
            </Button>
          ) : permission === "denied" ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
              <BellOff className="size-3" /> bloqueado
            </span>
          ) : null}
        </div>
      </div>

      <ul className="mt-3 space-y-2">
        {visible.map(({ bill, days }) => (
          <li key={bill.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/80 px-3 py-2">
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
