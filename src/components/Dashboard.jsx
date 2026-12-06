import { useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  CreditCard,
  Mic,
  PiggyBank,
  Plus,
  Receipt,
  Sparkles,
  Wallet,
} from "lucide-react";
import { canIBuy, cardAvailable, cardUtilization, manifesto } from "../lib/finance.js";
import { classify } from "../lib/localAdvisor.js";
import { dedupeStatement, parseStatement } from "../lib/importStatement.js";
import { brl, dueLabel, momentLabel, monthLabel, parseMoney, pct } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import AlertStrip from "./AlertStrip.jsx";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Money,
  ProgressBar,
  SectionHeading,
} from "./ui/primitives.jsx";

export default function Dashboard({ onAsk, onNavigate }) {
  const { snapshot, buckets, cards, totals, settings, expenses, actions } = useFinance();
  const openBills = snapshot.openBills.slice(0, 3);
  const recent = snapshot.expenses.slice(0, 3);
  const [buyDraft, setBuyDraft] = useState("");
  const buyAmount = parseMoney(buyDraft) ?? 0;
  const buyResult =
    Number.isFinite(buyAmount) && buyAmount > 0
      ? canIBuy(buyAmount, snapshot, settings.income)
      : null;

  const [importDraft, setImportDraft] = useState(null);
  const [importError, setImportError] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);

  return (
    <div className="space-y-5">
      <Card className="relative overflow-hidden border-0 bg-gradient-to-br from-primary-dark via-primary to-primary-bright text-white ring-0">
        <div className="pointer-events-none absolute -top-14 -right-10 size-44 rounded-full bg-white/10" aria-hidden />
        <div className="pointer-events-none absolute -bottom-16 -left-12 size-40 rounded-full bg-white/5" aria-hidden />

        <p className="text-[11px] font-semibold tracking-[0.18em] text-white/70 uppercase">
          Falta pagar em {monthLabel(snapshot.monthKey)}
        </p>
        <Money value={snapshot.billsRemaining} className="mt-1 block text-4xl font-extrabold" />
        <p className="mt-1 text-xs text-white/70">
          {snapshot.openCount === 0
            ? "Nenhum boleto em aberto neste mês."
            : `${snapshot.openCount} boleto(s) em aberto${snapshot.overdueCount ? ` · ${snapshot.overdueCount} em atraso` : ""}`}
          {snapshot.carriedOver.length
            ? ` · inclui ${brl(snapshot.carriedOverRemaining)} vencidos de meses anteriores`
            : ""}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] font-semibold tracking-wide text-white/60 uppercase">Já pago</p>
            <Money value={snapshot.paidInMonth} className="text-lg font-bold" />
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] font-semibold tracking-wide text-white/60 uppercase">Compras no mês</p>
            <Money value={snapshot.expensesTotal} className="text-lg font-bold" />
          </div>
        </div>
      </Card>

      <AlertStrip onOpenBills={() => onNavigate("bills")} />

      <div className="grid grid-cols-3 gap-2">
        <QuickAction icon={Plus} label="Novo boleto" onClick={() => onNavigate("bills", { openNew: true })} />
        <QuickAction icon={Mic} label="Falar gasto" onClick={() => onNavigate("assistant")} />
        <QuickAction icon={Camera} label="Foto do boleto" onClick={() => onNavigate("assistant", { openCamera: true })} />
      </div>

      <Thermometer buckets={buckets} income={settings.income} onIncome={(value) => actions.setSettings({ income: value })} />

      <Card>
        <SectionHeading icon={Sparkles} title="Posso comprar?" hint="Resposta auditável sobre a sua renda e os compromissos do mês." />
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(event) => event.preventDefault()}>
          <Field label="Valor da compra (R$)" htmlFor="buy" className="flex-1">
            <Input id="buy" inputMode="decimal" placeholder="Ex.: 350,00" value={buyDraft} onChange={(event) => setBuyDraft(event.target.value)} />
          </Field>
        </form>
        {buyResult ? (
          <p className={`mt-3 rounded-2xl px-3 py-2 text-sm font-medium ${buyResult.fits ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
            {buyResult.reason}
          </p>
        ) : (
          <p className="mt-3 text-xs text-slate-400">Digite um valor para avaliar.</p>
        )}
      </Card>

      <section>
        <SectionHeading
          icon={CreditCard}
          title="Cartões"
          hint={`${pct(totals.utilization)} do limite total em uso`}
          action={
            <Button size="sm" variant="ghost" onClick={() => onNavigate("cards")}>
              Melhor cartão <ArrowRight className="size-3.5" />
            </Button>
          }
        />
        {cards.length === 0 ? (
          <EmptyState icon={CreditCard} title="Nenhum cartão cadastrado" description="Cadastre um cartão para o otimizador sugerir onde passar cada compra." />
        ) : (
          <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1">
            {cards.map((card) => (
              <article key={card.id} className="w-60 shrink-0 snap-start rounded-3xl bg-white p-4 ring-1 ring-primary/5">
                <div className="flex items-center justify-between">
                  <p className="truncate text-sm font-bold text-primary-dark">{card.name}</p>
                  <Badge tone={cardUtilization(card) > 0.8 ? "danger" : cardUtilization(card) > 0.5 ? "warn" : "success"}>
                    {pct(cardUtilization(card))}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {card.bank} · fecha dia {card.closingDay}
                </p>
                <p className="mt-3 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Disponível</p>
                <Money value={cardAvailable(card)} className="text-lg font-extrabold text-primary" />
                <ProgressBar
                  value={cardUtilization(card)}
                  color={cardUtilization(card) > 0.8 ? "#dc2626" : "#2563eb"}
                  className="mt-2"
                  label={`Limite usado do ${card.name}`}
                />
              </article>
            ))}
          </div>
        )}
      </section>

      <Card>
        <SectionHeading icon={Receipt} title="Importar extrato / fatura" hint="OFX ou CSV. Só os débitos viram lançamentos (créditos são ignorados)." />
        <input
          ref={fileInputRef}
          type="file"
          accept=".ofx,.csv,.txt"
          className="hidden"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setImportError("");
            setImportNotice("");
            setImportDraft(null);
            try {
              const text = await file.text();
              const debits = parseStatement(text).filter((item) => item.type === "debit");
              if (debits.length === 0) {
                setImportError("Nenhum débito encontrado no arquivo.");
                return;
              }
              const { fresh, duplicates } = dedupeStatement(debits, expenses);
              if (fresh.length === 0) {
                setImportError(`Os ${duplicates.length} débito(s) deste arquivo já estão lançados — nada novo para importar.`);
                return;
              }
              if (duplicates.length) {
                setImportNotice(`${duplicates.length} débito(s) já lançado(s) foram ignorados.`);
              }
              setImportDraft(fresh);
            } catch (error) {
              setImportError(error?.message || "Não consegui ler o arquivo.");
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()}>
            Escolher arquivo
          </Button>
          {importDraft ? (
            <span className="text-xs text-slate-500">
              {importDraft.length} lançamento(s) prontos · total {brl(importDraft.reduce((s, i) => s + i.amount, 0))}
            </span>
          ) : null}
        </div>
        {importError ? <p className="mt-2 text-xs font-medium text-red-600">{importError}</p> : null}
        {importNotice ? <p className="mt-2 text-xs text-slate-500">{importNotice}</p> : null}
        {importDraft ? (
          <div className="mt-3 space-y-2">
            <ul className="max-h-40 space-y-1 overflow-auto rounded-2xl bg-slate-50 p-3 text-xs">
              {importDraft.slice(0, 8).map((item, index) => (
                <li key={index} className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-600">{item.date} · {item.description}</span>
                  <span className="tabular font-semibold text-slate-700">{brl(item.amount)}</span>
                </li>
              ))}
              {importDraft.length > 8 ? <li className="text-slate-400">…e mais {importDraft.length - 8}</li> : null}
            </ul>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={importing}
                onClick={() => {
                  setImporting(true);
                  for (const item of importDraft) {
                    const { category, subcategory } = classify(item.description);
                    actions.addExpense({
                      description: item.description,
                      amount: item.amount,
                      category,
                      subcategory,
                      date: `${item.date}T12:00:00`,
                    });
                  }
                  setImportDraft(null);
                  setImporting(false);
                }}
              >
                {importing ? "Importando…" : `Confirmar ${importDraft.length} lançamento(s)`}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setImportDraft(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      <section>
        <SectionHeading
          icon={Receipt}
          title="Próximos vencimentos"
          action={
            <Button size="sm" variant="ghost" onClick={() => onNavigate("bills")}>
              Todos <ArrowRight className="size-3.5" />
            </Button>
          }
        />
        {openBills.length === 0 ? (
          <EmptyState icon={Receipt} title="Nada vencendo neste mês" description="Todos os boletos do mês estão quitados." />
        ) : (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl bg-white ring-1 ring-primary/5">
            {openBills.map((bill) => {
              const remaining = bill.totalAmount - bill.paidAmount;
              return (
                <button
                  key={bill.id}
                  type="button"
                  onClick={() => onNavigate("bills")}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-primary/5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-primary-dark">{bill.creditor}</p>
                    <p className="text-[11px] text-slate-500">
                      {bill.category} · {dueLabel(bill.dueDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money value={remaining} className="block text-sm font-bold text-primary-dark" />
                    {bill.paidAmount > 0 ? (
                      <span className="text-[10px] font-semibold text-amber-600">parcial</span>
                    ) : (
                      <span className="text-[10px] text-slate-400">{dueLabel(bill.dueDate)}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <SectionHeading icon={Wallet} title="Últimos lançamentos" />
        {recent.length === 0 ? (
          <EmptyState icon={Wallet} title="Nenhum gasto lançado" description="Fale ou fotografe um gasto com o Secretário para começar." />
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-3xl bg-white ring-1 ring-primary/5">
            {recent.map((expense) => (
              <li key={expense.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-primary-dark">{expense.description}</p>
                  <p className="text-[11px] text-slate-500">
                    {expense.category}
                    {expense.cardName ? ` · ${expense.cardName}` : ""} · {momentLabel(expense.date)}
                  </p>
                </div>
                <Money value={expense.amount} className="text-sm font-bold text-red-600" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionHeading icon={Sparkles} title="Pergunte ao Secretário" hint="Respostas sobre os seus próprios números." />
        <div className="grid gap-2 sm:grid-cols-2">
          {manifesto.aiAdvisorPrompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              onClick={() => onAsk(prompt)}
              className="group rounded-3xl bg-white p-4 text-left ring-1 ring-primary/5 transition hover:-translate-y-0.5 hover:ring-primary/20"
            >
              <span className="text-[10px] font-bold tracking-wide text-accent-sky uppercase">{prompt.badge}</span>
              <p className="mt-1 text-sm font-semibold text-primary-dark group-hover:text-primary">{prompt.title}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function QuickAction({ icon: Icon, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-2 rounded-3xl bg-white px-2 py-3 text-[11px] font-semibold text-primary-dark ring-1 ring-primary/5 transition hover:-translate-y-0.5 hover:ring-primary/20"
    >
      <span className="grid size-9 place-items-center rounded-2xl bg-primary/5 text-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      {label}
    </button>
  );
}

function Thermometer({ buckets, income, onIncome }) {
  const [draft, setDraft] = useState("");

  if (!buckets.hasIncome) {
    return (
      <Card>
        <SectionHeading
          icon={PiggyBank}
          title="Termômetro 50/30/20"
          hint="Informe a renda do mês para comparar o seu gasto com a regra."
        />
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const value = parseMoney(draft) ?? 0;
            if (Number.isFinite(value) && value > 0) onIncome(value);
          }}
        >
          <Field label="Renda mensal (R$)" htmlFor="income" className="flex-1">
            <Input
              id="income"
              inputMode="decimal"
              placeholder="Ex.: 5200,00"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </Field>
          <Button type="submit" className="sm:w-32">
            Calcular
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <Card>
      <SectionHeading
        icon={PiggyBank}
        title="Termômetro 50/30/20"
        hint={`Sobre ${brl(income)} de renda`}
        action={
          <button
            type="button"
            onClick={() => onIncome(0)}
            className="text-[11px] font-semibold text-slate-400 hover:text-primary"
          >
            alterar renda
          </button>
        }
      />
      <div className="space-y-3">
        {buckets.buckets.map((bucket) => {
          const target = bucket.target * income;
          const ratio = target > 0 ? bucket.amount / target : 0;
          return (
            <div key={bucket.key}>
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-semibold text-primary-dark">
                  {bucket.label}
                  <span className="ml-1 font-normal text-slate-400">{pct(bucket.target)}</span>
                </span>
                <span className="tabular text-slate-500">
                  <Money value={bucket.amount} className="font-semibold text-primary-dark" /> / {brl(target)}
                </span>
              </div>
              <ProgressBar
                value={ratio}
                color={ratio > 1 ? "#dc2626" : bucket.color}
                label={`${bucket.label}: ${pct(ratio)} da meta`}
              />
              <p className="mt-1 text-[10px] text-slate-400">{bucket.hint}</p>
            </div>
          );
        })}
      </div>
      {buckets.debt > 0 ? (
        <p className="mt-3 rounded-2xl bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700">
          Cartão de crédito consumiu {brl(buckets.debt)} neste mês — fora das três faixas, porque dívida de cartão não é orçamento.
        </p>
      ) : null}
    </Card>
  );
}
