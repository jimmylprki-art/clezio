import { useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  CalendarDays,
  CreditCard,
  Mic,
  PiggyBank,
  Plus,
  SlidersHorizontal,
  Receipt,
  Sparkles,
  Wallet,
} from "lucide-react";
import { canIBuy, cardAvailable, cardUtilization, manifesto } from "../lib/finance.js";
import { classify } from "../lib/localAdvisor.js";
import { DUE_TEXT } from "../lib/due.js";
import { HOME_SECTIONS, toggleHomeSection } from "../lib/homeSections.js";
import { dedupeStatement, parseStatement } from "../lib/importStatement.js";
import { brl, dueLabel, momentLabel, monthLabel, parseMoney, pct } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { eventWhen, upcomingEvents } from "../lib/events.js";
import EventModal from "./EventModal.jsx";
import { agendaItems, dailyBrief, monthRing, weekStrip } from "../lib/agenda.js";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  MoneyInput,
  Modal,
  Money,
  ProgressBar,
  SectionHeading,
} from "./ui/primitives.jsx";

export default function Dashboard({ onAsk, onNavigate }) {
  const { snapshot, buckets, cards, totals, settings, expenses, actions, bills, events } = useFinance();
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
  const [customizing, setCustomizing] = useState(false);
  const hidden = settings.homeHidden ?? [];
  const show = (id) => !hidden.includes(id);
  // Par lado a lado no computador só quando os dois aparecem.
  const pairClass = (a, b) => `grid gap-4 ${show(a) && show(b) ? "lg:grid-cols-2" : ""}`;

  return (
    <div className="space-y-4">
      {show("brief") ? <BriefBubble bills={bills} onOpenChat={() => onNavigate("assistant")} /> : null}
      {show("ring") ? <RingCard snapshot={snapshot} bills={bills} /> : null}
      {show("agenda") ? <Agenda bills={bills} events={events} onNavigate={onNavigate} /> : null}

      {show("quick") ? (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <QuickAction icon={Camera} label="Foto do boleto" onClick={() => onNavigate("assistant", { openCamera: true })} />
          <QuickAction icon={Mic} label="Falar gasto" onClick={() => onNavigate("assistant")} />
          <QuickAction icon={Plus} label="Novo boleto" onClick={() => onNavigate("bills", { openNew: true })} />
        </div>
      ) : null}

      <div className={pairClass("thermometer", "canBuy")}>
      {show("thermometer") ? (
        <Thermometer buckets={buckets} income={settings.income} onIncome={(value) => actions.setSettings({ income: value })} />
      ) : null}

      {show("canBuy") ? (
      <Card>
        <SectionHeading icon={Sparkles} title="Posso comprar?" hint="Resposta auditável sobre a sua renda e os compromissos do mês." />
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(event) => event.preventDefault()}>
          <Field label="Valor da compra (R$)" htmlFor="buy" className="flex-1">
            <MoneyInput id="buy" placeholder="Ex.: 350,00" value={buyDraft} onChange={setBuyDraft} />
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
      ) : null}
      </div>

      {show("cards") ? (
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <article key={card.id} className="rounded-3xl bg-white p-4 ring-1 ring-primary/5">
                <div className="flex items-center justify-between">
                  <p className="truncate text-sm font-bold text-primary-dark">{card.name}</p>
                  <Badge tone={cardUtilization(card) > 0.8 ? "danger" : cardUtilization(card) > 0.5 ? "warn" : "success"}>
                    {pct(cardUtilization(card))}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {card.bank} · fecha dia {card.closingDay}
                </p>
                <p className="mt-3 text-[11px] text-slate-400">Disponível</p>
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
      ) : null}

      {show("import") ? (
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
      ) : null}

      <div className="grid gap-4">
      {show("recent") ? (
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
      ) : null}
      </div>

      {show("ask") ? (
      <section>
        <SectionHeading icon={Sparkles} title="Pergunte ao Secretário" hint="Respostas sobre os seus próprios números." />
        <div className="grid gap-2 sm:grid-cols-2">
          {manifesto.aiAdvisorPrompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              onClick={() => onAsk(prompt)}
              className="group rounded-3xl bg-white p-4 text-left ring-1 ring-primary/5 transition hover:ring-primary/20"
            >
              <span className="text-[11px] font-semibold text-accent-sky">{prompt.badge}</span>
              <p className="mt-1 text-sm font-semibold text-primary-dark group-hover:text-primary">{prompt.title}</p>
            </button>
          ))}
        </div>
      </section>
      ) : null}

      <div className="flex justify-center pt-2">
        <Button size="sm" variant="ghost" onClick={() => setCustomizing(true)}>
          <SlidersHorizontal className="size-4" /> Personalizar início
        </Button>
      </div>

      <Modal
        open={customizing}
        title="Personalizar início"
        description="Escolha o que aparece na tela inicial. O resumo do topo fica sempre."
        onClose={() => setCustomizing(false)}
      >
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl ring-1 ring-primary/5">
          {HOME_SECTIONS.map((section) => {
            const on = show(section.id);
            return (
              <li key={section.id}>
                <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                  <span className="text-sm font-medium text-primary-dark">{section.label}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={on}
                    checked={on}
                    onChange={() => actions.setSettings({ homeHidden: toggleHomeSection(hidden, section.id) })}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden
                    className={`relative h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-4 peer-focus-visible:ring-primary-bright/20 ${on ? "bg-primary-bright" : "bg-slate-200"}`}
                  >
                    <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-5.5" : "left-0.5"}`} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}

function QuickAction({ icon: Icon, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center justify-center gap-2 rounded-3xl bg-white px-2 py-4 text-xs font-semibold text-primary-dark ring-1 ring-primary/5 transition hover:ring-primary/20"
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
            <MoneyInput id="income" placeholder="Ex.: 5.200,00" value={draft} onChange={setDraft} />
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

/* ------------------------------------------------- recado + anel + agenda */

const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Recado do Secretário: uma frase com o que importa hoje. */
function BriefBubble({ bills, onOpenChat }) {
  const brief = dailyBrief(bills);
  return (
    <button type="button" onClick={onOpenChat} className="flex w-full items-start gap-2.5 text-left">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-dark text-white">
        <Sparkles className="size-4" aria-hidden />
      </span>
      <span className="flex-1 rounded-2xl rounded-tl-md bg-white px-4 py-3 text-sm leading-relaxed text-slate-700 ring-1 ring-primary/5">
        {brief.greeting}.{" "}
        {brief.parts.map((part, index) => (
          <span key={part.text}>
            {index > 0 ? " e " : ""}
            <span className={part.danger ? "font-semibold text-red-700" : undefined}>
              {index === 0 ? part.text.charAt(0).toUpperCase() + part.text.slice(1) : part.text}
            </span>
          </span>
        ))}
        .{" "}
        <span className="font-semibold whitespace-nowrap text-primary">Ver na conversa →</span>
      </span>
    </button>
  );
}

/** Anel do mês: pago (verde), vencido (vermelho), a pagar (cinza). */
function RingCard({ snapshot, bills }) {
  const ring = monthRing(snapshot, bills);
  const R = 46;
  const C = 2 * Math.PI * R;
  const paidLen = ring.paidShare * C;
  const overdueLen = ring.overdueShare * C;
  return (
    <section className="flex items-center gap-4 rounded-3xl bg-white p-4 ring-1 ring-primary/5 sm:p-5">
      <svg viewBox="0 0 120 120" className="size-28 shrink-0 sm:size-32" role="img" aria-label={`${ring.percentPaid}% do mês pago`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="#e8edf5" strokeWidth="13" />
        {paidLen > 0 ? (
          <circle cx="60" cy="60" r={R} fill="none" stroke="#059669" strokeWidth="13" strokeDasharray={`${paidLen} ${C}`} transform="rotate(-90 60 60)" />
        ) : null}
        {overdueLen > 0 ? (
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke="#dc2626"
            strokeWidth="13"
            strokeDasharray={`${overdueLen} ${C}`}
            strokeDashoffset={-paidLen}
            transform="rotate(-90 60 60)"
          />
        ) : null}
        <text x="60" y="58" textAnchor="middle" className="fill-primary-dark" style={{ fontSize: 22, fontWeight: 800 }}>
          {ring.percentPaid}%
        </text>
        <text x="60" y="76" textAnchor="middle" className="fill-slate-500" style={{ fontSize: 11 }}>
          pago
        </text>
      </svg>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs text-slate-500 first-letter:uppercase">Falta pagar em {monthLabel(snapshot.monthKey)}</p>
        <Money value={ring.owed} className="block text-2xl font-extrabold tracking-tight text-primary-dark sm:text-3xl" />
        <p className="flex items-center gap-1.5 text-xs text-emerald-700">
          <span className="size-2 rounded-full bg-emerald-600" aria-hidden /> <Money value={ring.paid} /> pago
        </p>
        <p className={`flex items-center gap-1.5 text-xs ${ring.overdue > 0 ? "font-semibold text-red-700" : "text-slate-400"}`}>
          <span className="size-2 rounded-full bg-red-600" aria-hidden /> <Money value={ring.overdue} /> vencido
        </p>
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <span className="size-2 rounded-full bg-slate-300" aria-hidden /> <Money value={ring.remaining} /> a pagar
        </p>
      </div>
    </section>
  );
}

/** Agenda: faixa da semana, compromissos e contas em aberto em ordem de urgência. */
function Agenda({ bills, events, onNavigate }) {
  const [eventForm, setEventForm] = useState(null);
  const [day, setDay] = useState(null);
  const [showOverdue, setShowOverdue] = useState(false);
  const strip = weekStrip(bills);
  const nextEvents = upcomingEvents(events);
  const shownEvents = day ? nextEvents.filter((event) => event.date === day) : nextEvents.slice(0, 4);
  const eventDays = new Set(nextEvents.map((event) => event.date));
  const all = agendaItems(bills);
  // Muitas vencidas empurravam o resto da tela: viram uma linha só, que abre ao tocar.
  const overdue = all.filter((item) => item.tone === "overdue");
  const grouped = !day && overdue.length > 1;
  const upcoming = grouped ? all.filter((item) => item.tone !== "overdue") : all;
  const items = day
    ? all.filter((item) => item.bill.dueDate === day).slice(0, 6)
    : [...(grouped && showOverdue ? overdue : []), ...upcoming.slice(0, 5)];
  const hidden = day ? 0 : upcoming.length - Math.min(upcoming.length, 5);
  const label = (item) => (item.tone === "overdue" ? `há ${-item.days} d` : item.days === 0 ? "hoje" : item.days === 1 ? "amanhã" : dueLabel(item.bill.dueDate).replace(/^vence /, ""));

  return (
    <section>
      <SectionHeading
        icon={CalendarDays}
        title="Agenda"
        action={
          <Button size="sm" variant="secondary" onClick={() => setEventForm(day ? { date: day } : {})}>
            <Plus className="size-3.5" /> Compromisso
          </Button>
        }
      />
      <div className="mb-3 grid grid-cols-7 gap-1.5">
        {strip.map((entry, index) => {
          const selected = day === entry.iso;
          return (
            <button
              key={entry.iso}
              type="button"
              onClick={() => setDay(selected ? null : entry.iso)}
              className={`flex flex-col items-center rounded-2xl py-2 text-center transition ${
                selected ? "bg-primary text-white" : index === 0 ? "bg-primary-dark text-white" : "bg-white text-primary-dark ring-1 ring-primary/5 hover:ring-primary/20"
              }`}
            >
              <span className={`text-[11px] ${selected || index === 0 ? "text-white/70" : "text-slate-400"}`}>{WEEKDAY_SHORT[entry.date.getDay()]}</span>
              <span className="text-base font-bold">{entry.date.getDate()}</span>
              <span className={`mt-0.5 size-1.5 rounded-full ${entry.count || eventDays.has(entry.iso) ? (selected || index === 0 ? "bg-white" : "bg-red-500") : "bg-transparent"}`} aria-hidden />
            </button>
          );
        })}
      </div>

      {shownEvents.length ? (
        <ul className="mb-2 space-y-2">
          {shownEvents.map((event) => (
            <li key={event.id}>
              <button
                type="button"
                onClick={() => setEventForm(event)}
                className="flex w-full items-center gap-3 rounded-2xl bg-white px-3 py-3 text-left ring-1 ring-primary/10"
              >
                <CalendarDays className="size-5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-primary-dark">{event.title}</span>
                  <span className="block text-xs text-slate-500 first-letter:uppercase">{eventWhen(event)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {eventForm ? <EventModal initial={eventForm} onClose={() => setEventForm(null)} /> : null}

      {grouped ? (
        <button
          type="button"
          aria-expanded={showOverdue}
          onClick={() => setShowOverdue((open) => !open)}
          className="mb-2 flex w-full items-center gap-3 rounded-2xl bg-red-50 px-3 py-3 text-left ring-1 ring-red-200"
        >
          <span className="grid h-9 min-w-9 shrink-0 place-items-center rounded-full bg-red-600 px-2 text-sm font-bold text-white">{overdue.length}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-red-800">Contas vencidas</span>
            <span className="block text-xs text-red-700">{showOverdue ? "Toque para esconder" : `A mais antiga está há ${-overdue[0].days} dia(s)`}</span>
          </span>
          <Money value={overdue.reduce((sum, item) => sum + item.remaining, 0)} className="shrink-0 text-sm font-bold text-red-800" />
        </button>
      ) : null}

      {items.length === 0 && (grouped || shownEvents.length) ? null : items.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={day ? "Nada vence nesse dia" : "Nenhuma conta em aberto"}
          description={day ? "Toque no dia de novo para ver tudo." : "Tudo em dia por aqui."}
        />
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const tone = item.tone;
            return (
              <li key={item.bill.id} className="flex gap-3">
                <span className={`w-14 shrink-0 pt-3 text-right text-xs font-semibold ${tone ? DUE_TEXT[tone] : "text-slate-400"}`}>{label(item)}</span>
                <button
                  type="button"
                  onClick={() => onNavigate(item.bill.payeeId ? "team" : "bills")}
                  className={`flex min-w-0 flex-1 items-center justify-between gap-3 border-l-4 px-3 py-2.5 text-left ${
                    tone === "overdue"
                      ? "border-red-500 bg-red-50"
                      : tone === "today" || tone === "soon"
                        ? "border-red-300 bg-rose-50"
                        : "border-slate-200 bg-white"
                  }`}
                >
                  <span className="min-w-0">
                    <span className={`block truncate text-sm font-semibold ${tone === "overdue" ? "text-red-800" : "text-primary-dark"}`}>{item.bill.creditor}</span>
                    <span className={`block text-xs ${tone === "overdue" ? "text-red-700" : "text-slate-500"}`}>
                      {item.bill.payeeId ? (item.bill.paymentMethod === "boleto" ? "boleto · equipe" : "Pix · equipe") : item.bill.category}
                    </span>
                  </span>
                  <Money value={item.remaining} className={`shrink-0 text-sm font-bold ${tone === "overdue" ? "text-red-800" : "text-primary-dark"}`} />
                </button>
              </li>
            );
          })}
          {hidden > 0 ? (
            <li className="pl-17 text-xs font-semibold text-primary">
              <button type="button" onClick={() => onNavigate("bills")}>
                + {hidden} outra(s) conta(s)
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
