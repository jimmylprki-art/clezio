import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Barcode,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  FileImage,
  Loader2,
  Plus,
  Receipt,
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
  paymentHistory,
} from "../lib/finance.js";
import { brl, dayLabel, dueLabel, daysUntil, monthLabel, parseMoney, round2, todayISO } from "../lib/format.js";
import { isTeamBill } from "../lib/team.js";
import { DUE_CARD, DUE_TEXT, barcodeLooksValid, cleanBarcode, dueTone, formatBarcode } from "../lib/due.js";
import { compressImage, getReceipt, uploadReceipt } from "../lib/receipts.js";
import { useFinance } from "../state/financeContext.js";
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Hero,
  IconButton,
  Input,
  Modal,
  Money,
  ProgressBar,
  Segmented,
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
      <Hero
        eyebrow={`Em aberto em ${monthLabel(activeMonth)}`}
        value={snapshot.billsRemaining}
        caption="saldo dos boletos do mês"
        action={
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Boleto
          </Button>
        }
        stats={[
          { label: "Total", value: snapshot.billsTotal },
          { label: "Pago", value: snapshot.billsPaid },
        ]}
      >
        {snapshot.overdueCount > 0 ? (
          <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-red-500/20 px-3 py-2 text-[11px] font-semibold text-white">
            <AlertTriangle className="size-3.5 shrink-0" /> {snapshot.overdueCount} boleto(s) vencido(s) — o alarme continua até a quitação.
          </p>
        ) : null}
      </Hero>

      <Segmented
        value={filter}
        onChange={setFilter}
        options={FILTERS.map((option) => ({
          ...option,
          count: pool(option.id).filter((bill) => matchesFilter(bill, option.id)).length,
        }))}
      />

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
        <ul className="grid gap-2 lg:grid-cols-2">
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

/** Abre a foto de um comprovante guardado no servidor. */
export function ReceiptViewer({ receiptId, onClose }) {
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!receiptId) return undefined;
    let alive = true;
    getReceipt(receiptId)
      .then((value) => alive && setPhoto(value))
      .catch((err) => alive && setError(err?.message || "Não consegui abrir o comprovante."));
    return () => {
      alive = false;
    };
  }, [receiptId]);
  return (
    <Modal open={Boolean(receiptId)} title="Comprovante" onClose={onClose}>
      {photo ? (
        <img src={photo} alt="Comprovante de pagamento" className="w-full rounded-2xl ring-1 ring-primary/10" />
      ) : (
        <p className="text-sm text-slate-500">{error || "Carregando…"}</p>
      )}
    </Modal>
  );
}

/** Lista "comprovante" das baixas que têm foto. */
export function ReceiptChips({ bill }) {
  const [open, setOpen] = useState(null);
  const withReceipt = paymentHistory(bill).filter((payment) => payment.receiptId);
  if (!withReceipt.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {withReceipt.map((payment) => (
        <button
          key={payment.receiptId}
          type="button"
          onClick={() => setOpen(payment.receiptId)}
          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
        >
          <Receipt className="size-3" /> Comprovante {payment.date ? payment.date.slice(8, 10) + "/" + payment.date.slice(5, 7) : ""} · {brl(payment.amount)}
        </button>
      ))}
      <ReceiptViewer key={open ?? "none"} receiptId={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** Código de barras do boleto: copiar para pagar no app do banco, ou colar um novo. */
export function BarcodeBox({ bill, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(bill.barcode ?? "");
  const [copied, setCopied] = useState(false);
  const code = cleanBarcode(bill.barcode);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setEditing(true);
    }
  };

  if (editing) {
    const digits = cleanBarcode(draft);
    return (
      <div className="mt-2 space-y-2 rounded-2xl bg-slate-50 p-2">
        <Input
          inputMode="numeric"
          autoFocus
          value={draft}
          placeholder="Cole ou digite a linha digitável"
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] ${digits && !barcodeLooksValid(digits) ? "text-amber-600" : "text-slate-400"}`}>
            {digits ? `${digits.length} números${barcodeLooksValid(digits) ? "" : " · boleto tem 47 ou 48"}` : "Só os números contam"}
          </span>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={() => {
                onSave(digits);
                setEditing(false);
              }}
            >
              Salvar
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!code) {
    return onSave ? (
      <button type="button" onClick={() => setEditing(true)} className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline">
        <Barcode className="size-3.5" /> Adicionar código de barras
      </button>
    ) : null;
  }

  return (
    <div className="mt-2 flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2">
      <Barcode className="size-4 shrink-0 text-slate-400" />
      <p className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-600" title={formatBarcode(code)}>
        {formatBarcode(code)}
      </p>
      {onSave ? (
        <button type="button" className="text-[11px] font-semibold text-slate-400 hover:text-primary" onClick={() => { setDraft(formatBarcode(code)); setEditing(true); }}>
          editar
        </button>
      ) : null}
      <Button size="sm" variant={copied ? "success" : "secondary"} onClick={copy} className="shrink-0">
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}

function BillRow({ bill, onPay, onReopen, onDelete }) {
  const { actions } = useFinance();
  const status = billStatus(bill);
  const remaining = billRemaining(bill);
  const days = daysUntil(bill.dueDate);
  const tone = dueTone(bill);
  // Próximo degrau da escada que ainda está à frente (10/7/1/0 dias).
  const aheadStep = [10, 7, 1, 0].find((step) => step <= days) ?? 10;

  return (
    <li className={`rounded-3xl p-4 ${tone ? DUE_CARD[tone] : "bg-white ring-1 ring-primary/5"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-bold text-primary-dark">{bill.creditor}</p>
            {tone === "overdue" ? <Badge tone="danger">Vencido</Badge> : tone === "today" ? <Badge tone="danger">Vence hoje</Badge> : null}
            <Badge tone={STATUS_TONE[status]}>{BILL_STATUS_LABELS[status]}</Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {bill.category} · {bill.subcategory} · vence {dayLabel(bill.dueDate)}
          </p>
        </div>
        <div className="text-right">
          <Money value={remaining > 0 ? remaining : bill.totalAmount} className="block text-base font-extrabold text-primary-dark" />
          <p className={`text-[11px] font-bold whitespace-nowrap ${tone ? DUE_TEXT[tone] : "text-slate-400"}`}>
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

      <ReceiptChips bill={bill} />

      {!isBillSettled(bill) || bill.barcode ? (
        <BarcodeBox key={bill.barcode} bill={bill} onSave={(barcode) => actions.updateBill(bill.id, { barcode })} />
      ) : null}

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

/**
 * Baixa com comprovante obrigatório (foto ou print do pagamento).
 * A foto vai para o servidor; a baixa guarda só o id do comprovante.
 */
export function PaymentModal({ bill, onClose, title = "Dar baixa" }) {
  const { actions } = useFinance();
  const [value, setValue] = useState(() => (bill ? String(billRemaining(bill)).replace(".", ",") : ""));
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  if (!bill) return null;

  const remaining = billRemaining(bill);
  const parsed = round2(parseMoney(value) ?? 0);
  const willSettle = parsed >= remaining - 0.005;
  const ready = parsed > 0 && Boolean(photo) && !busy;

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      setPhoto(await compressImage(file));
    } catch (err) {
      setError(err?.message || "Não consegui abrir a imagem.");
    }
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    if (parsed <= 0) return;
    if (!photo) {
      setError("Anexe o comprovante de pagamento para dar baixa.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const receiptId = await uploadReceipt(photo);
      actions.payBill(bill.id, parsed, { receiptId });
      onClose();
    } catch (err) {
      setError(err?.message || "Não consegui enviar o comprovante.");
      setBusy(false);
    }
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
          <Button onClick={submit} disabled={!ready}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            {busy ? "Enviando…" : `Baixar ${parsed > 0 ? brl(parsed) : ""}`}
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

        <div className={`rounded-2xl p-3 ${photo ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-amber-50 ring-1 ring-amber-200"}`}>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
            <Receipt className="size-3.5" /> Comprovante de pagamento <span className="text-red-600">*</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Obrigatório: foto ou print do comprovante do banco.</p>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pick} />
          {photo ? (
            <div className="mt-2 flex items-center gap-3">
              <img src={photo} alt="Comprovante" className="size-16 rounded-xl object-cover ring-1 ring-emerald-200" />
              <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                Trocar
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => fileRef.current?.click()}>
              <FileImage className="size-4" /> Anexar comprovante
            </Button>
          )}
        </div>
        {error ? <p className="text-xs font-semibold text-red-600">{error}</p> : null}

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
    barcode: "",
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
      barcode: cleanBarcode(form.barcode),
    });
    setForm({
      creditor: "",
      category: "Moradia",
      subcategory: "Luz",
      amount: "",
      dueDate: todayISO(),
      notes: "",
      barcode: "",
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

        <Field label="Código de barras (opcional)" hint="Cole a linha digitável para copiar na hora de pagar." className="sm:col-span-2">
          <Input
            inputMode="numeric"
            value={form.barcode}
            placeholder="23793.38128 60000.000003 …"
            onChange={(event) => update({ barcode: event.target.value })}
          />
        </Field>

        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(event) => update({ notes: event.target.value })} placeholder="Opcional" />
        </Field>
      </form>
    </Modal>
  );
}
