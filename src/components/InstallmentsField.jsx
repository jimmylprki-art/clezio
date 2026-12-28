import { MAX_INSTALLMENTS, isWeekend, resolveDates } from "../lib/installments.js";
import { Field, Input } from "./ui/primitives.jsx";

/**
 * "Parcelas": sempre começa em 1. Acima disso mostra a data de cada uma para conferir.
 * value: { count: texto digitado, dates: datas mudadas à mão por posição }.
 */
export default function InstallmentsField({ value, firstDate, onChange, className }) {
  const dates = resolveDates(value, firstDate);
  const weekend = dates.some(isWeekend);
  return (
    <div className={className}>
      <Field label="Parcelas" hint="1 = conta única. Ex.: 12 para a taxa de lixo do ano.">
        <Input
          inputMode="numeric"
          value={value.count}
          onChange={(event) => onChange({ count: event.target.value.replace(/\D/g, "").slice(0, 2), dates: {} })}
        />
      </Field>
      {Number(value.count) > MAX_INSTALLMENTS ? <p className="mt-1 text-[11px] text-amber-700">O máximo é {MAX_INSTALLMENTS} parcelas.</p> : null}
      {dates.length > 1 && firstDate ? (
        <div className="mt-2 rounded-2xl bg-slate-50 p-3">
          <p className="text-[11px] font-semibold text-slate-600">
            {dates.length} parcelas com o valor acima. Confira as datas{weekend ? "; as laranjas caem no fim de semana" : ""}.
          </p>
          <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
            {dates.map((date, index) => (
              <li key={index} className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <span className="w-10 shrink-0">
                  {index + 1}/{dates.length}
                </span>
                <Input
                  type="date"
                  aria-label={`Vencimento da parcela ${index + 1}`}
                  disabled={index === 0}
                  className={isWeekend(date) ? "bg-amber-50 text-amber-800" : undefined}
                  value={date}
                  onChange={(event) => event.target.value && onChange({ ...value, dates: { ...value.dates, [index]: event.target.value } })}
                />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">O código de barras muda em cada parcela: fotografe ou cole quando for pagar.</p>
        </div>
      ) : null}
    </div>
  );
}
