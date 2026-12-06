import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  ALERT_LABELS,
  BILL_STATUS_LABELS,
  billProgress,
  billRemaining,
  billStatus,
  isBillSettled,
  manifesto,
} from "../lib/finance.js";
import { brl, dayLabel, dueLabel, daysUntil, monthLabel, parseMoney, round2, todayISO } from "../lib/format.js";
import { isTeamBill } from "../lib/team.js";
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
  Select,
  Textarea,
} from "./ui/primitives.jsx";

const FILTERS = [
  { id: "open", label: "Em aberto" },
  { id: "partial", label: "Parciais" },
  { id: "paid", label: "Quitados" },
  { id: "all", label: "Todos" },
  { id: "team", label: "Equipe" },
];

const matchesFilter = (bill, filter) => {
  if (filter === "all") return true;
  if (filter === "open") return !isBillSettled(bill);
  if (filter === "team") return isTeamBill(bill);
  return billStatus(bill) === filter;
};

const STATUS_TONE = { pending: "sky", partial: "warn", paid: "success" };

export default function Bills({ openNew = false }) {
  const { snapshot, actions, activeMonth } = useFinance();
  const [filter, setFilter] = useState("open");
  const [hideTeam, setHideTeam] = useState(false);
  // "Ocultar Equipe" vale para os outros filtros; o filtro Equipe sempre mostra a equipe.
  const visible = useMemo(
    () => (hideTeam ? snapshot.bills.filter((bill) => !isTeamBill(bill)) : snapshot.bills),
    [hideTeam, snapshot.bills],
  );
  const pool = (id) => (id === "team" ? snapshot.bills : visible);
  const [payTarget, setPayTarget] = useState(null);
  const [creating, setCreating] = useState(() => Boolean(openNew));

  const bills = useMemo(
    () => (filter === "team" ? snapshot.bills : visible).filter((bill) => matchesFilter(bill, filter)),
    [filter, snapshot.bills, visible],
  );
  const teamCount = snapshot.bills.filter(isTeamBill).length;

  return (
    <div className="space-y-4">
      <Card className="bg-gradient-to-br from-primary-dark to-primary text-white ring-0">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.18em] text-white/60 uppercase">
              {monthLabel(activeMonth)}
            </p>
            <Money value={snapshot.billsRemaining} className="mt-1 block text-3xl font-extrabold" />
            <p className="text-xs text-white/70">saldo em aberto nos boletos do mês</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Boleto
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Mini label="Total" value={snapshot.billsTotal} />
          <Mini label="Pago" value={snapshot.billsPaid} />
          <Mini label="Em aberto" value={snapshot.billsRemaining} />
        </div>
        {snapshot.overdueCount > 0 ? (
          <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-red-500/20 px-3 py-2 text-[11px] font-semibold text-white">
            <AlertTriangle className="size-3.5" /> {snapshot.overdueCount} boleto(s) vencido(s) — o alarme continua tocando até a quitação.
          </p>
        ) : null}
      </Card>

      <div className="flex flex-wrap gap-1 rounded-2xl bg-white p-1 ring-1 ring-primary/5">
        {FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => setFilter(option.id)}
            className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              filter === option.id ? "bg-primary text-white" : "text-slate-500 hover:text-primary"
            }`}
          >
            {option.label}
            <span className="ml-1 text-[10px] opacity-70">
              {pool(option.id).filter((bill) => matchesFilter(bill, option.id)).length}
            </span>
          </button>
        ))}
      </div>

      {teamCount > 0 && filter !== "team" ? (
        <label className="flex items-center gap-2 px-1 text-xs font-semibold text-slate-500">
          <input type="checkbox" className="size-4 accent-primary" checked={hideTeam} onChange={(event) => setHideTeam(event.target.checked)} />
          Ocultar pagamentos da Equipe ({teamCount})
        </label>
      ) : null}

      {bills.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Nenhum boleto neste filtro"
          description="Adicione um boleto ou mude o mês no topo para ver outro período."
          action={
            <Button size="sm" variant="secondary" onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Novo boleto
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2">
          {bills.map((bill) => (
            <BillRow
              key={bill.id}
              bill={bill}
              onPay={() => setPayTarget(bill)}
              onReopen={() => actions.reopenBill(bill.id)}
              onDelete={() => actions.removeBill(bill.id)}
            />
          ))}
        </ul>
      )}

      <PaymentModal key={payTarget?.id ?? "none"} bill={payTarget} onClose={() => setPayTarget(null)} />
      <NewBillModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function Mini({ label, value }) {
  return (
    <div className="rounded-2xl bg-white/10 px-2 py-2">
      <p className="text-[10px] font-semibold text-white/60 uppercase">{label}</p>
      <Money value={value} className="text-sm font-bold" />
    </div>
  );
}

function BillRow({ bill, onPay, onReopen, onDelete }) {
  const status = billStatus(bill);
  const remaining = billRemaining(bill);
  const days = daysUntil(bill.dueDate);
  // Próximo degrau da escada que ainda está à frente (10/7/1/0 dias).
  const aheadStep = [10, 7, 1, 0].find((step) => step <= days) ?? 10;

  return (
    <li className="rounded-3xl bg-white p-4 ring-1 ring-primary/5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-bold text-primary-dark">{bill.creditor}</p>
            <Badge tone={STATUS_TONE[status]}>{BILL_STATUS_LABELS[status]}</Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {bill.category} · {bill.subcategory} · vence {dayLabel(bill.dueDate)}
          </p>
        </div>
        <div className="text-right">
          <Money value={remaining > 0 ? remaining : bill.totalAmount} className="block text-base font-extrabold text-primary-dark" />
          <p className={`text-[10px] font-semibold whitespace-nowrap ${days < 0 ? "text-red-600" : days <= 3 ? "text-amber-600" : "text-slate-400"}`}>
            {isBillSettled(bill) ? "quitado" : dueLabel(bill.dueDate)}
          </p>
        </div>
      </div>

      <div className="mt-3">
        <ProgressBar
          value={billProgress(bill)}
          color={status === "paid" ? "#059669" : status === "partial" ? "#d97706" : "#2563eb"}
          label={`${bill.creditor}: ${Math.round(billProgress(bill) * 100)}% pago`}
        />
        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
          <span>
            pago <Money value={bill.paidAmount} /> de <Money value={bill.totalAmount} />
          </span>
          {isBillSettled(bill) ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
              <CheckCircle2 className="size-3" /> sem alarme
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 font-semibold ${days < 0 ? "text-red-600" : "text-amber-600"}`}
            >
              <BellRing className="size-3" />{" "}
              {days < 0 ? "alarme em atraso" : days === 0 ? "alarme hoje" : `alarme: ${ALERT_LABELS[aheadStep]}`}
            </span>
          )}
        </div>
      </div>

      {bill.notes ? <p className="mt-2 rounded-xl bg-slate-50 px-2 py-1 text-[11px] text-slate-500">{bill.notes}</p> : null}

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button size="sm" variant="secondary" onClick={onPay} disabled={isBillSettled(bill)}>
            <Wallet className="size-4" /> Dar baixa
          </Button>
          {status === "pending" ? null : (
            <IconButton label="Reabrir boleto" className="size-9" onClick={onReopen}>
              <RotateCcw className="size-4" />
            </IconButton>
          )}
        </div>
        <IconButton label="Excluir boleto" className="size-9 hover:bg-red-50 hover:text-red-600" onClick={onDelete}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </li>
  );
}

export function PaymentModal({ bill, onClose, title = "Dar baixa" }) {
  const { actions } = useFinance();
  const [value, setValue] = useState(() => (bill ? String(billRemaining(bill)).replace(".", ",") : ""));

  if (!bill) return null;

  const remaining = billRemaining(bill);
  const parsed = round2(parseMoney(value) ?? 0);
  const willSettle = parsed >= remaining - 0.005;

  const submit = (event) => {
    event.preventDefault();
    if (parsed <= 0) return;
    actions.payBill(bill.id, parsed);
    onClose();
  };

  return (
    <Modal
      open={Boolean(bill)}
      title={title}
      description={`${bill.creditor} · saldo de ${brl(remaining)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={parsed <= 0}>
            <CheckCircle2 className="size-4" /> Baixar {parsed > 0 ? brl(parsed) : ""}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Valor da baixa (R$)" hint="Baixa parcial mantém o alarme ativo até zerar o saldo.">
          <Input inputMode="decimal" autoFocus value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>

        <div className="flex gap-2">
          {[0.25, 0.5, 1].map((fraction) => (
            <Button
              key={fraction}
              size="sm"
              variant="subtle"
              onClick={() => setValue(String(round2(remaining * fraction)))}
            >
              {fraction === 1 ? "Quitar tudo" : `${Math.round(fraction * 100)}%`}
            </Button>
          ))}
        </div>

        <div className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
          <p className="flex justify-between">
            <span>Saldo hoje</span>
            <span className="font-semibold">{brl(remaining)}</span>
          </p>
          <p className="mt-1 flex justify-between">
            <span>Saldo depois</span>
            <span className="font-semibold">{brl(Math.max(0, remaining - parsed))}</span>
          </p>
          <p className="mt-2 flex items-center gap-1 text-[11px]">
            <CalendarClock className="size-3" />
            {willSettle ? "Quitação total: o alarme é desligado." : "Parcial: o alarme segue ativo."}
          </p>
        </div>

        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function NewBillModal({ open, onClose }) {
  const { actions } = useFinance();
  const categories = manifesto.initialData.categories;
  const [form, setForm] = useState({
    creditor: "",
    category: "Moradia",
    subcategory: "Luz",
    amount: "",
    dueDate: todayISO(),
    notes: "",
  });

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = (event) => {
    event.preventDefault();
    const amount = round2(parseMoney(form.amount) ?? 0);
    if (!form.creditor.trim() || amount <= 0) return;

    actions.addBill({
      creditor: form.creditor.trim(),
      category: form.category,
      subcategory: form.subcategory,
      totalAmount: amount,
      dueDate: form.dueDate,
      notes: form.notes.trim(),
    });
    setForm({
      creditor: "",
      category: "Moradia",
      subcategory: "Luz",
      amount: "",
      dueDate: todayISO(),
      notes: "",
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      title="Novo boleto"
      description="Alarme automático em 10, 7 e 1 dia antes e no vencimento."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button form="new-bill" type="submit">
            <Plus className="size-4" /> Adicionar
          </Button>
        </>
      }
    >
      <form id="new-bill" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Beneficiário" className="sm:col-span-2">
          <Input
            required
            value={form.creditor}
            placeholder="Celesc — Energia"
            onChange={(event) => update({ creditor: event.target.value })}
          />
        </Field>

        <Field label="Categoria">
          <Select
            value={form.category}
            onChange={(event) => {
              const category = event.target.value;
              update({ category, subcategory: categories[category]?.[0] ?? "Outros" });
            }}
          >
            {Object.keys(categories).map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
        </Field>

        <Field label="Subcategoria">
          <Select value={form.subcategory} onChange={(event) => update({ subcategory: event.target.value })}>
            {(categories[form.category] ?? ["Outros"]).map((subcategory) => (
              <option key={subcategory}>{subcategory}</option>
            ))}
          </Select>
        </Field>

        <Field label="Valor total (R$)">
          <Input
            required
            inputMode="decimal"
            value={form.amount}
            placeholder="285,50"
            onChange={(event) => update({ amount: event.target.value })}
          />
        </Field>

        <Field label="Vencimento">
          <Input type="date" value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
        </Field>

        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(event) => update({ notes: event.target.value })} placeholder="Opcional" />
        </Field>
      </form>
    </Modal>
  );
}
