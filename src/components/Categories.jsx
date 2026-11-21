import { useState } from "react";
import { ChevronDown, ChevronUp, PiggyBank, Tags, Target, Wallet } from "lucide-react";
import { colorForCategory } from "../lib/finance.js";
import { subscriptionExpenses } from "../lib/localAdvisor.js";
import { brl, monthLabel, pct } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Money,
  ProgressBar,
  SectionHeading,
} from "./ui/primitives.jsx";

export default function Categories() {
  const { categories, snapshot, buckets, settings, activeMonth, actions } = useFinance();
  const [expanded, setExpanded] = useState(null);
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState("");

  const total = categories.reduce((sum, entry) => sum + entry.total, 0);
  const subs = subscriptionExpenses(snapshot.expenses);
  const subsTotal = subs.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  return (
    <div className="space-y-4">
      <Card className="bg-gradient-to-br from-primary-dark to-primary text-white ring-0">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-white/60 uppercase">
          {monthLabel(activeMonth)}
        </p>
        <Money value={total} className="mt-1 block text-3xl font-extrabold" />
        <p className="text-xs text-white/70">gasto classificado (compras + boletos pagos)</p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {buckets.buckets.map((bucket) => (
            <div key={bucket.key} className="rounded-2xl bg-white/10 p-2.5">
              <p className="truncate text-[10px] font-semibold text-white/60 uppercase">{bucket.label}</p>
              <Money value={bucket.amount} className="text-xs font-bold" />
            </div>
          ))}
        </div>
      </Card>

      {subs.length > 0 ? (
        <Card className="border-0 bg-gradient-to-br from-amber-50 to-amber-100/40 ring-1 ring-amber-200/60">
          <SectionHeading icon={Tags} title="Assinaturas detectadas" hint={`${subs.length} cobrança(s) no mês`} />
          <div className="flex items-baseline justify-between">
            <Money value={subsTotal} className="text-2xl font-extrabold text-amber-800" />
            <p className="text-[11px] text-amber-700">
              {pct(subsTotal / (total || 1))} do gasto do mês
            </p>
          </div>
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
            {subs.map((expense) => (
              <li key={expense.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{expense.description}</span>
                <span className="tabular font-semibold">{brl(expense.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {categories.length === 0 ? (
        <EmptyState
          icon={Tags}
          title="Nada classificado neste mês"
          description="Lance um gasto pelo Secretário ou dê baixa em um boleto para ver as categorias aqui."
        />
      ) : (
        <ul className="space-y-2">
          {categories.map((entry) => {
            const color = colorForCategory(entry.category);
            const share = total > 0 ? entry.total / total : 0;
            const budget = settings.budgets[entry.category];
            const isOpen = expanded === entry.category;
            const isEditing = editing === entry.category;

            return (
              <li key={entry.category} className="rounded-3xl bg-white p-4 ring-1 ring-primary/5">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : entry.category)}
                  className="flex w-full items-start justify-between gap-3 text-left"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="mt-0.5 size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-primary-dark">{entry.category}</p>
                      <p className="text-[11px] text-slate-500">
                        {pct(share)} do mês · {entry.subcategories.length} subcategoria(s)
                        {entry.fromBills > 0 ? ` · ${brl(entry.fromBills)} em boletos` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Money value={entry.total} className="text-sm font-extrabold text-primary-dark" />
                    {isOpen ? <ChevronUp className="size-4 text-slate-400" /> : <ChevronDown className="size-4 text-slate-400" />}
                  </div>
                </button>

                <ProgressBar value={share} color={color} className="mt-3" label={`${entry.category}: ${pct(share)} do mês`} />

                {isEditing ? (
                  <form
                    className="mt-3 flex items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const value = Number(String(draft).replace(/\./g, "").replace(",", ".")) || 0;
                      actions.setBudget(entry.category, value);
                      setEditing(null);
                      setDraft("");
                    }}
                  >
                    <Field label="Meta mensal (R$)" className="flex-1">
                      <Input inputMode="decimal" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} />
                    </Field>
                    <Button type="submit" size="sm">
                      Salvar
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancelar
                    </Button>
                  </form>
                ) : (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {budget ? (
                      <p className="text-[11px] text-slate-500">
                        meta {brl(budget)} ·{" "}
                        <span className={entry.total > budget ? "font-semibold text-red-600" : "font-semibold text-emerald-600"}>
                          {entry.total > budget ? `${pct((entry.total - budget) / budget)} acima` : `${pct(1 - entry.total / budget)} abaixo`}
                        </span>
                      </p>
                    ) : (
                      <p className="flex items-center gap-1 text-[11px] text-slate-400">
                        <Target className="size-3" /> sem meta definida
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(entry.category);
                        setDraft(budget ? String(budget) : "");
                      }}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      {budget ? "ajustar meta" : "definir meta"}
                    </button>
                  </div>
                )}

                {isOpen ? (
                  <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-2">
                    {entry.subcategories.map((subcategory) => (
                      <li key={subcategory.name} className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">{subcategory.name}</span>
                        <span className="tabular font-semibold text-slate-500">{brl(subcategory.total)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Card>
        <SectionHeading icon={PiggyBank} title="Como o total é calculado" />
        <p className="text-xs leading-relaxed text-slate-500">
          Cada categoria soma as compras do mês <strong>e</strong> o valor já pago de boletos daquela categoria — somar o
          boleto cheio duplicaria a fatura do cartão. Boletos ainda não pagos aparecem no saldo em aberto, não como gasto.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1">
            <Wallet className="size-3" /> compras: <Money value={snapshot.expensesTotal} />
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-emerald-700">
            <Wallet className="size-3" /> boletos pagos: <Money value={snapshot.billsPaid} />
          </span>
        </div>
      </Card>
    </div>
  );
}
