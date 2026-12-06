import { useMemo, useState } from "react";
import {
  Calculator,
  CreditCard,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  cardAvailable,
  cardUtilization,
  daysUntilClosing,
  daysUntilDue,
  recommendCard,
} from "../lib/finance.js";
import { brl, parseMoney, pct, round2 } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Money,
  ProgressBar,
  SectionHeading,
} from "./ui/primitives.jsx";

export default function Cards() {
  const { cards, totals, actions } = useFinance();
  const [amount, setAmount] = useState("150");
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);

  const value = round2(parseMoney(amount) ?? 0);
  const recommendation = useMemo(() => recommendCard(cards, value), [cards, value]);

  return (
    <div className="space-y-4">
      <Card className="bg-gradient-to-br from-primary-dark to-primary text-white ring-0">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-white/60 uppercase">Limite total</p>
        <Money value={totals.limit} className="mt-1 block text-3xl font-extrabold" />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] font-semibold text-white/60 uppercase">Em uso</p>
            <Money value={totals.used} className="text-sm font-bold" />
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-[10px] font-semibold text-white/60 uppercase">Disponível</p>
            <Money value={totals.available} className="text-sm font-bold" />
          </div>
        </div>
        <ProgressBar value={totals.utilization} color="#0ea5e9" className="mt-3 bg-white/20" label="Uso do limite total" />
        <p className="mt-1 text-[11px] text-white/70">{pct(totals.utilization)} do limite total comprometido</p>
      </Card>

      <Card>
        <SectionHeading icon={Calculator} title="Onde passar?" hint="Otimizador: limite livre, uso e data de fechamento." />
        <Field label="Valor da compra (R$)">
          <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>

        {recommendation.best ? (
          <div className="mt-3 rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-100">
            <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-wide text-emerald-700 uppercase">
              <Sparkles className="size-3" /> Melhor cartão
            </p>
            <p className="mt-1 text-base font-extrabold text-emerald-900">{recommendation.best.name}</p>
            <p className="mt-1 text-xs text-emerald-800">{recommendation.reason}</p>
          </div>
        ) : (
          <div className="mt-3 rounded-2xl bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-100">
            {recommendation.reason}
          </div>
        )}

        {recommendation.ranked.length > 1 ? (
          <ul className="mt-3 space-y-1.5">
            {recommendation.ranked.slice(0, 4).map((entry, index) => (
              <li key={entry.card.id} className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-2.5 py-2 text-xs">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-[10px] font-bold text-primary ring-1 ring-primary/10">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-primary-dark">{entry.card.name}</span>
                  <span className="block text-[11px] text-slate-500">
                    fecha em {entry.closing}d · vence em {entry.due}d
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold text-primary-dark tabular">{Math.round(entry.utilizationAfter * 100)}%</span>
                  <span className="block text-[10px] text-slate-400">do limite</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <section>
        <SectionHeading
          icon={CreditCard}
          title="Meus cartões"
          hint={`${cards.length} cartão(ões)`}
          action={
            <Button size="sm" variant="secondary" onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Novo
            </Button>
          }
        />

        {cards.length === 0 ? (
          <EmptyState icon={CreditCard} title="Nenhum cartão" description="Cadastre limite e datas de fechamento para o otimizador funcionar." />
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {cards.map((card) => (
              <li key={card.id} className="rounded-3xl bg-white p-4 ring-1 ring-primary/5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-primary-dark">{card.name}</p>
                    <p className="text-[11px] text-slate-500">{card.bank || "—"}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <IconButton label={`Editar ${card.name}`} className="size-8" onClick={() => setEditing(card)}>
                      <Pencil className="size-3.5" />
                    </IconButton>
                    <IconButton
                      label={`Excluir ${card.name}`}
                      className="size-8 hover:bg-red-50 hover:text-red-600"
                      onClick={() => actions.removeCard(card.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase">Disponível</p>
                    <Money value={cardAvailable(card)} className="font-bold text-primary" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-400 uppercase">Usado</p>
                    <Money value={card.used} className="font-semibold text-slate-600" />
                  </div>
                </div>

                <ProgressBar
                  value={cardUtilization(card)}
                  color={cardUtilization(card) > 0.8 ? "#dc2626" : cardUtilization(card) > 0.5 ? "#d97706" : "#2563eb"}
                  className="mt-2"
                  label={`Limite usado do ${card.name}`}
                />

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">limite {brl(card.limit)}</Badge>
                  <Badge tone="primary">fecha dia {card.closingDay}</Badge>
                  <Badge tone="sky">vence dia {card.dueDay}</Badge>
                </div>
                <p className="mt-2 flex items-center gap-1 text-[10px] text-slate-400">
                  <TrendingUp className="size-3" />
                  fecha em {daysUntilClosing(card)}d · vence em {daysUntilDue(card)}d
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <CardModal
        key={`new-${creating}`}
        open={creating}
        card={null}
        onClose={() => setCreating(false)}
        onSave={(data) => {
          actions.addCard(data);
          setCreating(false);
        }}
      />
      <CardModal
        key={`${editing?.id ?? "none"}-${Boolean(editing)}`}
        open={Boolean(editing)}
        card={editing}
        onClose={() => setEditing(null)}
        onSave={(data) => {
          actions.updateCard(editing.id, data);
          setEditing(null);
        }}
      />
    </div>
  );
}

function CardModal({ open, card, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    name: card?.name ?? "",
    bank: card?.bank ?? "",
    limit: String(card?.limit ?? ""),
    used: String(card?.used ?? ""),
    closingDay: card?.closingDay ?? 5,
    dueDay: card?.dueDay ?? 12,
  }));

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = (event) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    onSave({
      name: form.name.trim(),
      bank: form.bank.trim(),
      limit: round2(parseMoney(form.limit) ?? 0),
      used: round2(parseMoney(form.used) ?? 0),
      closingDay: Number(form.closingDay) || 1,
      dueDay: Number(form.dueDay) || 10,
    });
  };

  return (
    <Modal
      open={open}
      title={card ? "Editar cartão" : "Novo cartão"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button form="card-form" type="submit">
            Salvar
          </Button>
        </>
      }
    >
      <form id="card-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" className="sm:col-span-2">
          <Input required value={form.name} onChange={(event) => update({ name: event.target.value })} placeholder="Nubank Ultravioleta" />
        </Field>
        <Field label="Banco">
          <Input value={form.bank} onChange={(event) => update({ bank: event.target.value })} placeholder="Nu Pagamentos" />
        </Field>
        <Field label="Limite (R$)">
          <Input inputMode="decimal" value={form.limit} onChange={(event) => update({ limit: event.target.value })} placeholder="12000" />
        </Field>
        <Field label="Já usado (R$)">
          <Input inputMode="decimal" value={form.used} onChange={(event) => update({ used: event.target.value })} placeholder="3200" />
        </Field>
        <Field label="Dia de fechamento">
          <Input type="number" min="1" max="31" value={form.closingDay} onChange={(event) => update({ closingDay: event.target.value })} />
        </Field>
        <Field label="Dia de vencimento">
          <Input type="number" min="1" max="31" value={form.dueDay} onChange={(event) => update({ dueDay: event.target.value })} />
        </Field>
      </form>
    </Modal>
  );
}
