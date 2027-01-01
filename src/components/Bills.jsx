import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Barcode,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileImage,
  Loader2,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Send,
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
  paymentHistory,
} from "../lib/finance.js";
import { brl, dayLabel, dueLabel, daysUntil, monthKeyOf, monthLabel, parseMoney, round2, todayISO } from "../lib/format.js";
import { isTeamBill } from "../lib/team.js";
import { DUE_CARD, DUE_TEXT, barcodeLooksValid, cleanBarcode, dueTone, formatBarcode } from "../lib/due.js";
import { compressImage, getReceipt, uploadReceipt } from "../lib/receipts.js";
import { duplicateMessage, findDuplicateBill } from "../lib/duplicates.js";
import { ONE_INSTALLMENT, installmentBills, resolveDates } from "../lib/installments.js";
import { billInterest, interestSummary } from "../lib/interest.js";
import { IMAGE_OR_PDF, isPdf, readPdf } from "../lib/pdf.js";
import { checkPin, makePin } from "../lib/pin.js";
import { INVOICE_GRACE_DAYS, invoiceAttached, invoiceRequiredFor, invoiceSkipped } from "../lib/invoices.js";
import { InvoiceStatus } from "./Invoices.jsx";
import InstallmentsField from "./InstallmentsField.jsx";
import { knownBanks, lastCategoryFor, searchBills } from "../lib/supplierMemory.js";
import { moneyText } from "../lib/moneyMask.js";
import { NEEDS_CONFIRM, checkReceipt, photoKey, receiptUsedBy } from "../lib/receiptCheck.js";
import { barcodeIsValid } from "../lib/barcodeCheck.js";
import { customCategoryIdFor } from "../lib/customCategories.js";
import { readReceipt } from "../lib/ai.js";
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
  MoneyInput,
} from "./ui/primitives.jsx";

const FILTERS = [
  { id: "open", label: "Em aberto" },
  { id: "partial", label: "Parciais" },
  { id: "paid", label: "Quitados" },
  { id: "all", label: "Todos" },
  { id: "team", label: "Pix" },
];

const matchesFilter = (bill, filter) => {
  if (filter === "all") return true;
  if (filter === "open") return !isBillSettled(bill);
  if (filter === "team") return isTeamBill(bill);
  return billStatus(bill) === filter;
};

const STATUS_TONE = { pending: "sky", partial: "warn", paid: "success" };

export default function Bills({ openNew = false, focusSearch = false }) {
  const { snapshot, bills: allBills, cards, actions, activeMonth } = useFinance();
  const [query, setQuery] = useState("");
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
  const [saved, setSaved] = useState(null);

  const interest = interestSummary({ bills: allBills, cards }, activeMonth);
  const searching = Boolean(query.trim());
  const bills = useMemo(
    () =>
      searching
        ? searchBills(allBills, query)
        : (filter === "team" ? snapshot.bills : visible).filter((bill) => matchesFilter(bill, filter)),
    [allBills, filter, query, searching, snapshot.bills, visible],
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
          <p className="mt-3 flex items-center gap-1.5 rounded-2xl bg-red-500/20 px-3 py-2 text-xs font-semibold text-white">
            <AlertTriangle className="size-3.5 shrink-0" /> {snapshot.overdueCount} boleto(s) vencido(s) — o alarme continua até a quitação.
          </p>
        ) : null}
      </Hero>

      {interest.total > 0 ? (
        <div className="rounded-3xl bg-white p-4 ring-1 ring-primary/5">
          <p className="text-sm font-bold text-primary-dark">Juros e multas pagos</p>
          <dl className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-500">
            <div>
              <dt className="first-letter:uppercase">{monthLabel(activeMonth)}</dt>
              <dd><Money value={interest.month} className="text-base font-bold text-red-700" /></dd>
            </div>
            <div>
              <dt>Desde o começo</dt>
              <dd><Money value={interest.total} className="text-base font-bold text-red-700" /></dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Boletos {brl(interest.bills.total)} · Cartões {brl(interest.cards.total)}. É o que os comprovantes mostram acima do valor original.
          </p>
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
        <Input
          type="search"
          autoFocus={focusSearch}
          aria-label="Buscar boleto"
          className="pl-10"
          value={query}
          placeholder="Buscar nome, valor ou data"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {searching ? (
        <p className="px-1 text-xs font-semibold text-slate-500">
          {bills.length === 1 ? "1 boleto encontrado" : `${bills.length} boletos encontrados`} em todos os meses, pagos e em aberto.
        </p>
      ) : (
        <Segmented
          wrap={FILTERS.length > 4}
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((option) => ({
            ...option,
            count: pool(option.id).filter((bill) => matchesFilter(bill, option.id)).length,
          }))}
        />
      )}

      {saved ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-4 shrink-0" /> Boleto salvo: {saved.creditor}, {brl(saved.totalAmount)}{saved.parts > 1 ? `, em ${saved.parts} parcelas` : ""}.
            {monthKeyOf(saved.dueDate) !== activeMonth ? ` Vence em ${monthLabel(monthKeyOf(saved.dueDate))}.` : ""}
          </span>
          {monthKeyOf(saved.dueDate) !== activeMonth ? (
            <Button size="sm" variant="secondary" onClick={() => actions.setActiveMonth(monthKeyOf(saved.dueDate))}>
              Ver esse mês
            </Button>
          ) : null}
        </div>
      ) : null}

      {!searching && teamCount > 0 && filter !== "team" ? (
        <label className="flex min-h-9 items-center gap-2 px-1 text-xs font-semibold text-slate-500">
          <input type="checkbox" className="size-4 accent-primary" checked={hideTeam} onChange={(event) => setHideTeam(event.target.checked)} />
          Ocultar pagamentos do Pix ({teamCount})
        </label>
      ) : null}

      {bills.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={searching ? "Nada encontrado" : "Nenhum boleto neste filtro"}
          description={searching ? "Tente só uma parte do nome, o valor (801,58) ou o vencimento (07/12)." : "Adicione um boleto ou mude o mês no topo para ver outro período."}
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
      <NewBillModal open={creating} onClose={() => setCreating(false)} onSaved={setSaved} />
    </div>
  );
}

/** Manda o comprovante pelo WhatsApp ou outro app; sem isso no aparelho, baixa a imagem. */
async function sendReceipt(photo, name = "comprovante.jpg") {
  const blob = await (await fetch(photo)).blob();
  const file = new File([blob], name, { type: blob.type || "image/jpeg" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch((error) => {
      if (error?.name !== "AbortError") throw error;
    });
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Abre a foto de um comprovante guardado no servidor. */
export function ReceiptViewer({ receiptId, title = "Comprovante", fileName, onClose }) {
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
    <Modal open={Boolean(receiptId)} title={title} onClose={onClose}>
      {photo ? (
        <>
          <Button className="w-full" onClick={() => sendReceipt(photo, fileName).catch(() => setError("Não consegui enviar. Segure o dedo na imagem para salvar."))}>
            <Send className="size-4" /> Enviar
          </Button>
          {error ? <p className="text-xs font-semibold text-red-600">{error}</p> : null}
          <img src={photo} alt={title} className="w-full rounded-2xl ring-1 ring-primary/10" />
        </>
      ) : (
        <p className="text-sm text-slate-500">{error || "Carregando…"}</p>
      )}
    </Modal>
  );
}

/** Foto da conta em si (nota, recibo), anexada no lançamento. */
export function PhotoButton({ photoId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => setOpen(true)}>
        <FileImage className="size-3.5" /> Ver foto da conta
      </Button>
      {open ? <ReceiptViewer receiptId={photoId} title="Foto da conta" onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Lista "comprovante" das baixas que têm foto. */
export function ReceiptChips({ bill }) {
  const [open, setOpen] = useState(null);
  const history = paymentHistory(bill);
  const withReceipt = history.filter((payment) => payment.receiptId);
  const without = history.filter((payment) => payment.noReceipt);
  if (!withReceipt.length && !without.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {withReceipt.map((payment) => (
        <button
          key={payment.receiptId}
          type="button"
          onClick={() => setOpen(payment.receiptId)}
          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
        >
          <Receipt className="size-3" /> Comprovante {payment.date ? payment.date.slice(8, 10) + "/" + payment.date.slice(5, 7) : ""} · {brl(payment.amount)}{payment.paidWith ? ` · ${payment.paidWith}` : ""}
        </button>
      ))}
      {without.map((payment, index) => (
        <span key={`${payment.date}-${index}`} className="rounded-xl bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
          Sem comprovante {payment.date ? `${payment.date.slice(8, 10)}/${payment.date.slice(5, 7)}` : ""} · {brl(payment.amount)}{payment.paidWith ? ` · ${payment.paidWith}` : ""}: {payment.noReceipt}
        </span>
      ))}
      <ReceiptViewer key={open ?? "none"} receiptId={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** Cola da área de transferência; se o navegador não deixar, avisa para segurar o dedo no campo. */
function PasteButton({ onPaste }) {
  const [failed, setFailed] = useState(false);
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const digits = cleanBarcode(text);
      setFailed(!digits);
      if (digits) onPaste(digits);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <Button type="button" size="sm" variant="secondary" onClick={paste}>
        <ClipboardPaste className="size-3.5" /> Colar código
      </Button>
      {failed ? <span className="text-xs text-amber-700">Não achei um código copiado. Copie e tente de novo, ou segure o dedo no campo.</span> : null}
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
        <PasteButton onPaste={setDraft} />
        <div className="flex items-center justify-between gap-2">
          <span className={`text-xs ${digits && !barcodeLooksValid(digits) ? "text-amber-600" : "text-slate-500"}`}>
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
      <button type="button" onClick={() => setEditing(true)} className="tap mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
        <Barcode className="size-3.5" /> Adicionar código de barras
      </button>
    ) : null;
  }

  return (
    <div className="mt-2 flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2">
      <Barcode className="size-4 shrink-0 text-slate-500" />
      <p className="min-w-0 flex-1 truncate font-mono text-xs text-slate-600" title={formatBarcode(code)}>
        {formatBarcode(code)}
        {barcodeIsValid(code) ? null : <span className="block font-sans text-amber-700">Confira: lido errado</span>}
      </p>
      {onSave ? (
        <button type="button" className="tap text-xs font-semibold text-slate-500 hover:text-primary" onClick={() => { setDraft(formatBarcode(code)); setEditing(true); }}>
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
            {bill.installment ? <Badge tone="neutral">Parcela {bill.installment.number}/{bill.installment.of}</Badge> : null}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {bill.category} · {bill.subcategory} · vence {dayLabel(bill.dueDate)}
          </p>
        </div>
        <div className="text-right">
          <Money value={remaining > 0 ? remaining : bill.totalAmount} className="block text-base font-extrabold text-primary-dark" />
          <p className={`text-xs font-bold whitespace-nowrap ${tone ? DUE_TEXT[tone] : "text-slate-500"}`}>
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
        <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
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

      {bill.notes ? <p className="mt-2 rounded-xl bg-slate-50 px-2 py-1 text-xs text-slate-500">{bill.notes}</p> : null}

      {billInterest(bill) > 0 ? (
        <p className="mt-2 text-xs font-semibold text-red-700">
          Original {brl(bill.totalAmount)} · juros e multa {brl(billInterest(bill))} · pago {brl(round2(bill.paidAmount + billInterest(bill)))}
        </p>
      ) : null}
      <ReceiptChips bill={bill} />
      <InvoiceStatus bill={bill} />
      {bill.photoId ? <PhotoButton photoId={bill.photoId} /> : null}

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
export function PaymentModal({ bill, onClose, title, mode = "pay" }) {
  const receiving = mode === "receive";
  const isCard = mode === "card";
  const { actions, bills, receivables, cards, settings, people } = useFinance();
  const [noReceipt, setNoReceipt] = useState(false);
  // Nota fiscal (pessoa MEI): foto da NF, ou pagar sem ela com a senha.
  const [invoicePhoto, setInvoicePhoto] = useState(null);
  const [noInvoice, setNoInvoice] = useState(false);
  const [invoiceReason, setInvoiceReason] = useState("");
  const invoiceRef = useRef(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [value, setValue] = useState(() => (bill ? moneyText(billRemaining(bill)) : ""));
  const [photo, setPhoto] = useState(null);
  // Leitura do valor no comprovante: null (sem foto), { reading: true } ou { amount, failed }.
  const [receipt, setReceipt] = useState(null);
  const [manualOk, setManualOk] = useState(false);
  const [paidWith, setPaidWith] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const readToken = useRef(0);

  if (!bill) return null;

  const banks = knownBanks([...bills, ...receivables, ...cards]);
  const remaining = billRemaining(bill);
  const parsed = round2(parseMoney(value) ?? 0);
  const willSettle = parsed >= remaining - 0.005;
  const key = photo ? photoKey(photo) : "";
  const usedBy = receiptUsedBy([...bills, ...receivables, ...cards], key);
  const verdict =
    receipt && !receipt.reading
      ? checkReceipt({
          read: receipt.amount,
          typed: parsed,
          remaining,
          answered: !receipt.failed,
          isReceipt: receipt.isReceipt,
          payee: receipt.payee,
          // Recebimento cai na conta da própria pessoa, e a fatura sai no nome do banco.
          creditor: receiving || isCard ? "" : bill.creditor,
        })
      : null;
  const valueOk =
    verdict && !usedBy && (verdict.status === "match" || verdict.status === "interest" || (NEEDS_CONFIRM.has(verdict.status) && manualOk));
  const needsInvoice = mode === "pay" && invoiceRequiredFor(bill, people) && !bill.invoiceId;
  const receiptOk = noReceipt ? reason.trim().length >= 3 : Boolean(photo) && Boolean(valueOk);
  const invoiceOk = !needsInvoice || Boolean(invoicePhoto) || (noInvoice && invoiceReason.trim().length >= 3);
  const usesPin = noReceipt || (needsInvoice && noInvoice);
  const pinOk = !usesPin || (pin.length >= 4 && Boolean(settings.pin));
  const ready = parsed > 0 && receiptOk && invoiceOk && pinOk && !busy;

  const pickInvoice = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      setInvoicePhoto(await compressImage(isPdf(file) ? (await readPdf(file, 1600)).file : file));
    } catch (err) {
      setError(err?.message || "Não consegui abrir a nota fiscal.");
    }
  };

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setManualOk(false);
    let data;
    try {
      data = await compressImage(isPdf(file) ? (await readPdf(file, 1600)).file : file);
    } catch (err) {
      setError(err?.message || "Não consegui abrir a imagem.");
      return;
    }
    setPhoto(data);
    const token = ++readToken.current;
    setReceipt({ reading: true });
    try {
      const result = await readReceipt(data, {
        onWait: (seconds) => token === readToken.current && setReceipt({ reading: true, waiting: seconds }),
      });
      if (token === readToken.current) {
        setReceipt({ amount: result?.amount ?? null, isReceipt: result?.isReceipt, payee: result?.payee ?? "", failed: false });
      }
    } catch {
      if (token === readToken.current) setReceipt({ amount: null, failed: true });
    }
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    if (parsed <= 0) return;
    const pay = isCard ? actions.payCard : receiving ? actions.receivePayment : actions.payBill;
    if (!noReceipt && !photo) {
      setError("Anexe o comprovante de pagamento para dar baixa.");
      return;
    }
    if (!noReceipt && !valueOk) {
      setError("Confira o valor: a baixa precisa bater com o comprovante.");
      return;
    }
    if (needsInvoice && !invoiceOk) {
      setError("Anexe a nota fiscal ou escolha pagar sem ela.");
      return;
    }
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      if (usesPin && !(await checkPin(pin, settings.pin))) {
        setPin("");
        throw new Error("Senha errada.");
      }
      let extra;
      if (noReceipt) {
        extra = { noReceipt: reason.trim(), paidWith: paidWith.trim() };
      } else {
        const receiptId = await uploadReceipt(photo, {
          kind: "payment",
          direction: receiving ? "receive" : "pay",
          creditor: bill.creditor,
          category: bill.category,
          amount: parsed,
          date: todayISO(),
          paidWith: paidWith.trim(),
          billId: bill.id,
        });
        extra = { receiptId, receiptKey: key, paidWith: paidWith.trim(), receiptAmount: verdict?.amount ?? null };
      }
      let invoicePatch = null;
      if (needsInvoice && invoicePhoto) {
        const invoiceId = await uploadReceipt(invoicePhoto, {
          kind: "invoice",
          creditor: bill.creditor,
          category: bill.category,
          amount: parsed,
          date: todayISO(),
          billId: bill.id,
        });
        invoicePatch = { invoiceRequired: true, ...invoiceAttached(invoiceId) };
      } else if (needsInvoice) {
        invoicePatch = invoiceSkipped(invoiceReason, new Date(), bill.invoicePendingSince);
      }
      pay(bill.id, parsed, extra);
      if (invoicePatch) actions.updateBill(bill.id, invoicePatch);
      onClose();
    } catch (err) {
      setError(err?.message || "Não consegui enviar o comprovante.");
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(bill)}
      title={title ?? (receiving ? "Registrar recebimento" : "Dar baixa")}
      description={`${bill.creditor} · saldo de ${brl(remaining)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={!ready}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            {busy ? "Enviando…" : `${receiving ? "Recebi" : "Baixar"} ${parsed > 0 ? brl(parsed) : ""}`}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label={receiving ? "Valor recebido (R$)" : "Valor da baixa (R$)"}
          hint={isCard ? "O valor pago volta para o limite do cartão." : receiving ? "Recebimento parcial mantém o lembrete até zerar." : "Baixa parcial mantém o alarme ativo até zerar o saldo."}
        >
          <MoneyInput autoFocus value={value} onChange={setValue} />
        </Field>

        <div className="flex gap-2">
          {[0.25, 0.5, 1].map((fraction) => (
            <Button
              key={fraction}
              size="sm"
              variant="subtle"
              onClick={() => setValue(moneyText(round2(remaining * fraction)))}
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
          {isCard ? null : (
            <p className="mt-2 flex items-center gap-1 text-xs">
              <CalendarClock className="size-3" />
              {willSettle ? "Quitação total: o alarme é desligado." : "Parcial: o alarme segue ativo."}
            </p>
          )}
        </div>

        <Field
          label={receiving ? "Recebi em (banco ou conta)" : "Paguei por (banco ou conta)"}
          hint="Opcional. Depois é só buscar pelo nome do banco para achar o comprovante."
        >
          <Input value={paidWith} maxLength={40} placeholder="Ex.: Sicredi" onChange={(event) => setPaidWith(event.target.value)} />
        </Field>
        {banks.length ? (
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {banks.map((bank) => (
              <Button key={bank} type="button" size="sm" variant={bank === paidWith ? "primary" : "subtle"} onClick={() => setPaidWith(bank)}>
                {bank}
              </Button>
            ))}
          </div>
        ) : null}

        {noReceipt ? (
          <div className="space-y-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
            <p className="text-xs font-semibold text-amber-900">Baixa sem comprovante</p>
            {settings.pin ? (
              <>
                <Field label="Motivo (fica registrado na conta)">
                  <Input value={reason} maxLength={200} placeholder="Ex.: pago em dinheiro" onChange={(event) => setReason(event.target.value)} />
                </Field>
                <Field label="Senha do app">
                  <Input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} />
                </Field>
              </>
            ) : (
              <CreatePin />
            )}
            <Button size="sm" variant="ghost" onClick={() => setNoReceipt(false)}>
              Tenho o comprovante
            </Button>
          </div>
        ) : (
        <div className={`rounded-2xl p-3 ${photo ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-amber-50 ring-1 ring-amber-200"}`}>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
            <Receipt className="size-3.5" /> {receiving ? "Comprovante do recebimento" : "Comprovante de pagamento"}{" "}
            <span className="text-red-600">*</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Obrigatório: foto, print ou PDF do comprovante do banco.</p>
          <input ref={fileRef} type="file" accept={IMAGE_OR_PDF} className="hidden" onChange={pick} />
          {photo ? (
            <div className="mt-2 flex items-center gap-3">
              <img src={photo} alt="Comprovante" className="size-16 rounded-xl object-cover ring-1 ring-emerald-200" />
              <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                Trocar
              </Button>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                <FileImage className="size-4" /> Anexar comprovante
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { setError(""); setNoReceipt(true); }}>
                Não tenho o comprovante
              </Button>
            </div>
          )}
        </div>
        )}
        {needsInvoice ? (
          noInvoice ? (
            <div className="space-y-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
              <p className="text-xs font-semibold text-amber-900">Pagar sem a nota fiscal</p>
              {settings.pin ? (
                <>
                  <Field label="Motivo (fica registrado no pagamento)">
                    <Input value={invoiceReason} maxLength={200} placeholder="Ex.: ele manda a nota amanhã" onChange={(event) => setInvoiceReason(event.target.value)} />
                  </Field>
                  {noReceipt ? null : (
                    <Field label="Senha do app">
                      <Input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} />
                    </Field>
                  )}
                  <p className="text-xs text-amber-800">
                    A nota fica pendente: o aviso fica no Início, daqui a {INVOICE_GRACE_DAYS} dias o Clézio cobra todo dia, e ela aparece no link do funcionário em Notas fiscais pendentes.
                  </p>
                </>
              ) : noReceipt ? (
                <p className="text-xs text-amber-800">Crie a senha do app no quadro de cima.</p>
              ) : (
                <CreatePin />
              )}
              <Button size="sm" variant="ghost" onClick={() => setNoInvoice(false)}>
                Tenho a nota fiscal
              </Button>
            </div>
          ) : (
            <div className={`rounded-2xl p-3 ${invoicePhoto ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-amber-50 ring-1 ring-amber-200"}`}>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-dark">
                <FileImage className="size-3.5" /> Nota fiscal <span className="text-red-600">*</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Obrigatória para pagar {bill.creditor}: foto, print ou PDF da nota.</p>
              <input ref={invoiceRef} type="file" accept={IMAGE_OR_PDF} className="hidden" onChange={pickInvoice} />
              {invoicePhoto ? (
                <div className="mt-2 flex items-center gap-3">
                  <img src={invoicePhoto} alt="Nota fiscal" className="size-16 rounded-xl object-cover ring-1 ring-emerald-200" />
                  <Button size="sm" variant="ghost" onClick={() => invoiceRef.current?.click()}>
                    Trocar
                  </Button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => invoiceRef.current?.click()}>
                    <FileImage className="size-4" /> Anexar nota fiscal
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => { setError(""); setNoInvoice(true); }}>
                    Pagar sem a nota
                  </Button>
                </div>
              )}
            </div>
          )
        ) : null}
        {photo && !noReceipt ? (
          <ReceiptVerdict
            receipt={receipt}
            usedBy={usedBy}
            creditor={bill.creditor}
            verdict={verdict}
            typed={parsed}
            manualOk={manualOk}
            onManualOk={setManualOk}
            onUseAmount={(amount) => setValue(moneyText(amount))}
            onSwap={() => fileRef.current?.click()}
          />
        ) : null}
        {error ? <p className="text-xs font-semibold text-red-600">{error}</p> : null}

        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

/** Quem ainda não tem a senha do app cria aqui mesmo, sem perder o que já preencheu. */
function CreatePin() {
  const { actions } = useFinance();
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");

  const create = async () => {
    setError("");
    try {
      const pin = await makePin(next);
      if (next !== again) throw new Error("As duas senhas não são iguais.");
      actions.setSettings({ pin });
    } catch (err) {
      setError(err.message);
    }
  };
  const field = (label, value, set) => (
    <Field label={label}>
      <Input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={value} onChange={(event) => set(event.target.value.replace(/\D/g, ""))} />
    </Field>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-amber-800">Você ainda não tem a senha do app. Crie agora, com 4 a 8 números: ela vai ser pedida sempre que pagar assim.</p>
      {field("Senha nova", next, setNext)}
      {field("Repita a senha nova", again, setAgain)}
      {error ? <p role="alert" className="text-xs font-semibold text-red-600">{error}</p> : null}
      <Button size="sm" onClick={create} disabled={next.length < 4 || again.length < 4}>
        Criar senha
      </Button>
    </div>
  );
}

/** Resultado da conferência do valor do comprovante. */
function ReceiptVerdict({ receipt, usedBy, creditor, verdict, typed, manualOk, onManualOk, onUseAmount, onSwap }) {
  if (usedBy) {
    return (
      <div role="alert" className="rounded-2xl bg-red-50 p-3 text-xs text-red-700 ring-1 ring-red-200">
        <p className="font-semibold">Este comprovante já foi usado em {usedBy.creditor ?? usedBy.name}. Anexe o comprovante desta conta.</p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={onSwap}>
          Trocar comprovante
        </Button>
      </div>
    );
  }
  if (!receipt || receipt.reading) {
    return (
      <p className="flex items-center gap-2 rounded-2xl bg-slate-50 p-3 text-xs font-semibold text-slate-600">
        <Loader2 className="size-4 animate-spin" /> {receipt?.waiting ? `A IA gratuita pediu uma pausa. Confiro de novo em ${receipt.waiting} segundos…` : "Conferindo o comprovante…"}
      </p>
    );
  }
  if (verdict?.status === "match") {
    return (
      <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
        <CheckCircle2 className="size-4" /> Comprovante confere: {brl(verdict.amount)}.
      </p>
    );
  }
  if (verdict?.status === "interest") {
    return (
      <p className="rounded-2xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
        Comprovante de {brl(verdict.amount)}: inclui {brl(verdict.extra)} de juros ou multa. A baixa quita o boleto.
      </p>
    );
  }
  if (verdict?.status === "not_receipt") {
    return (
      <div role="alert" className="rounded-2xl bg-red-50 p-3 text-xs text-red-700 ring-1 ring-red-200">
        <p className="font-semibold">Esta foto não parece um comprovante de pagamento. A baixa só sai com o comprovante do banco.</p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={onSwap}>
          Trocar comprovante
        </Button>
      </div>
    );
  }
  if (verdict?.status === "mismatch") {
    return (
      <div role="alert" className="rounded-2xl bg-red-50 p-3 text-xs text-red-700 ring-1 ring-red-200">
        <p className="font-semibold">
          O comprovante mostra {brl(verdict.amount)}, mas a baixa é de {brl(typed)}. Não dá para baixar assim.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => onUseAmount(verdict.amount)}>
            Baixar {brl(verdict.amount)} do comprovante
          </Button>
          <Button size="sm" variant="ghost" onClick={onSwap}>
            Trocar comprovante
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
      <p className="font-semibold">
        {receipt.failed
          ? "Não consegui conferir o comprovante agora (sem conexão com a IA)."
          : verdict?.status === "other_payee"
            ? `O comprovante é de ${brl(verdict.amount)} para ${verdict.payee}, e esta conta é de ${creditor}.`
            : verdict?.status === "interest_high"
              ? `O comprovante é de ${brl(verdict.amount)}, ${brl(verdict.extra)} a mais que a conta.`
              : "É um comprovante, mas não consegui ler o valor."}
      </p>
      <label className="mt-1 flex min-h-9 items-center gap-2 font-semibold">
        <input type="checkbox" className="size-4" checked={manualOk} onChange={(event) => onManualOk(event.target.checked)} />
        {verdict?.status === "unknown" ? `Conferi: o comprovante é de ${brl(typed)}` : "Conferi: é desta conta mesmo"}
      </label>
    </div>
  );
}

function NewBillModal({ open, onClose, onSaved }) {
  const [pickedCategory, setPickedCategory] = useState(false);
  const { actions, bills, categoryTree: categories, customCategories } = useFinance();
  const [dupError, setDupError] = useState("");
  const [installments, setInstallments] = useState(ONE_INSTALLMENT);
  const [form, setForm] = useState({
    creditor: "",
    category: "Moradia",
    subcategory: "Luz",
    amount: "",
    dueDate: todayISO(),
    notes: "",
    barcode: "",
  });

  const update = (patch) => {
    setDupError("");
    setForm((current) => ({ ...current, ...patch }));
  };

  const submit = (event) => {
    event.preventDefault();
    const amount = round2(parseMoney(form.amount) ?? 0);
    if (!form.creditor.trim() || amount <= 0 || !form.dueDate) {
      setDupError(!form.creditor.trim() ? "Falta o beneficiário." : amount <= 0 ? "Falta o valor." : "Falta o vencimento.");
      return;
    }

    const input = {
      creditor: form.creditor.trim(),
      category: form.category,
      subcategory: form.subcategory,
      totalAmount: amount,
      dueDate: form.dueDate,
      notes: form.notes.trim(),
      barcode: cleanBarcode(form.barcode),
      customCategoryId: customCategoryIdFor(customCategories, form.category),
    };
    const dup = findDuplicateBill(bills, input);
    if (dup) {
      setDupError(`${duplicateMessage(dup)} Não cadastrei de novo.`);
      return;
    }
    const parts = installmentBills(input, resolveDates(installments, input.dueDate));
    actions.addBills(parts);
    onSaved?.({ ...input, parts: parts.length });
    setInstallments(ONE_INSTALLMENT);
    setPickedCategory(false);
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
            onBlur={() => {
              // Fornecedor conhecido: já entra na categoria da última vez, se a pessoa não escolheu outra.
              const known = pickedCategory ? null : lastCategoryFor(bills, form.creditor, categories);
              if (known) update(known);
            }}
          />
        </Field>

        <Field label="Categoria">
          <Select
            value={form.category}
            onChange={(event) => {
              const category = event.target.value;
              setPickedCategory(true);
              update({ category, subcategory: categories[category]?.[0] ?? "Outros" });
            }}
          >
            {Object.keys(categories).map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
        </Field>

        <Field label="Subcategoria">
          <Select value={form.subcategory} onChange={(event) => { setPickedCategory(true); update({ subcategory: event.target.value }); }}>
            {(categories[form.category] ?? ["Outros"]).map((subcategory) => (
              <option key={subcategory}>{subcategory}</option>
            ))}
          </Select>
        </Field>

        <Field label={Number(installments.count) > 1 ? "Valor de cada parcela (R$)" : "Valor total (R$)"}>
          <MoneyInput required value={form.amount} placeholder="285,50" onChange={(amount) => update({ amount })} />
        </Field>

        <Field label="Vencimento">
          <Input type="date" value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
        </Field>

        <InstallmentsField className="sm:col-span-2" value={installments} firstDate={form.dueDate} onChange={setInstallments} />

        <Field label="Código de barras (opcional)" hint="Cole a linha digitável para copiar na hora de pagar." className="sm:col-span-2">
          <Input
            inputMode="numeric"
            value={form.barcode}
            placeholder="23793.38128 60000.000003 …"
            onChange={(event) => update({ barcode: event.target.value })}
          />
          <PasteButton onPaste={(barcode) => update({ barcode })} />
        </Field>

        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(event) => update({ notes: event.target.value })} placeholder="Opcional" />
        </Field>
        {dupError ? (
          <p role="alert" className="rounded-2xl bg-red-50 p-3 text-xs font-semibold text-red-700 ring-1 ring-red-200 sm:col-span-2">
            {dupError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
