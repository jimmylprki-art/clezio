import { useRef, useState } from "react";
import { BellRing, FileImage, FileText, Loader2 } from "lucide-react";
import { invoiceAttached, invoiceOverdue, isInvoicePending, pendingInvoices } from "../lib/invoices.js";
import { brl } from "../lib/format.js";
import { IMAGE_OR_PDF, isPdf, readPdf } from "../lib/pdf.js";
import { compressImage, uploadReceipt } from "../lib/receipts.js";
import { useFinance } from "../state/financeContext.js";
import { ReceiptViewer } from "./Bills.jsx";
import { Button, Card, Modal } from "./ui/primitives.jsx";

const dm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");

/** Situação da nota fiscal no cartão do pagamento: anexada (ver) ou pendente (anexar). */
export function InvoiceStatus({ bill }) {
  const [viewing, setViewing] = useState(false);
  const [attaching, setAttaching] = useState(false);
  if (bill.invoiceId) {
    return (
      <>
        <button
          type="button"
          onClick={() => setViewing(true)}
          className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
        >
          <FileText className="size-3" /> Nota fiscal{bill.invoiceFrom === "link" ? " (enviada pelo link)" : ""}
        </button>
        {viewing ? <ReceiptViewer receiptId={bill.invoiceId} title={`Nota fiscal · ${bill.creditor}`} onClose={() => setViewing(false)} /> : null}
      </>
    );
  }
  if (!isInvoicePending(bill)) return null;
  const late = invoiceOverdue(bill);
  return (
    <div className={`mt-2 flex flex-wrap items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold ring-1 ${late ? "bg-red-50 text-red-700 ring-red-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
      <BellRing className="size-3.5" /> Nota fiscal pendente desde {dm(bill.invoicePendingSince)}
      <Button size="sm" variant="secondary" onClick={() => setAttaching(true)}>
        Anexar nota
      </Button>
      {attaching ? <AttachInvoiceModal bill={bill} onClose={() => setAttaching(false)} /> : null}
    </div>
  );
}

/** Anexar depois a NF de um pagamento feito sem ela. */
export function AttachInvoiceModal({ bill, onClose }) {
  const { actions } = useFinance();
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      setPhoto(await compressImage(isPdf(file) ? (await readPdf(file, 1600)).file : file));
    } catch (err) {
      setError(err?.message || "Não consegui abrir a nota fiscal.");
    }
  };

  const save = async () => {
    if (!photo || busy) return;
    setBusy(true);
    setError("");
    try {
      const invoiceId = await uploadReceipt(photo, {
        kind: "invoice",
        creditor: bill.creditor,
        category: bill.category,
        amount: bill.paidAmount || bill.totalAmount,
        date: String(bill.invoicePendingSince ?? "").slice(0, 10) || undefined,
        billId: bill.id,
      });
      actions.updateBill(bill.id, invoiceAttached(invoiceId, "owner"));
      onClose();
    } catch (err) {
      setError(err?.message || "Não consegui guardar a nota fiscal.");
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={`Nota fiscal · ${bill.creditor}`}
      description={`Pagamento de ${brl(bill.paidAmount || bill.totalAmount)} feito sem a nota em ${dm(bill.invoicePendingSince)}.`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={!photo || busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />} {busy ? "Enviando…" : "Guardar nota"}
          </Button>
        </>
      }
    >
      <input ref={fileRef} type="file" accept={IMAGE_OR_PDF} className="hidden" onChange={pick} />
      {photo ? <img src={photo} alt="Nota fiscal" className="mb-3 max-h-64 w-full rounded-2xl object-contain ring-1 ring-primary/10" /> : null}
      <Button variant="secondary" className="h-auto! min-h-11 max-w-full py-2 whitespace-normal!" onClick={() => fileRef.current?.click()}>
        <FileImage className="size-4" /> {photo ? "Trocar" : "Escolher foto, print ou PDF"}
      </Button>
      {error ? <p className="mt-2 text-xs font-semibold text-red-600">{error}</p> : null}
    </Modal>
  );
}

/**
 * Notas fiscais pendentes: as que passaram de 2 dias aparecem em vermelho.
 * Some quando todas foram anexadas (pelo dono ou pelo funcionário no link).
 */
export function PendingInvoicesCard({ onlyOverdue = false }) {
  const { bills } = useFinance();
  const [attaching, setAttaching] = useState(null);
  // No Início só as que já passaram dos 2 dias: é ali que o app "cobra".
  const pending = pendingInvoices(bills).filter((bill) => !onlyOverdue || invoiceOverdue(bill));
  if (!pending.length) return null;
  const late = pending.filter((bill) => invoiceOverdue(bill)).length;
  return (
    <Card className={late ? "bg-red-50 ring-red-200" : "bg-amber-50 ring-amber-200"}>
      <p className={`flex items-center gap-2 text-[15px] font-bold ${late ? "text-red-800" : "text-amber-900"}`}>
        <BellRing className="size-4" /> {pending.length === 1 ? "1 nota fiscal pendente" : `${pending.length} notas fiscais pendentes`}
      </p>
      <p className={`text-xs ${late ? "text-red-700" : "text-amber-800"}`}>
        Pix pago sem a nota. O funcionário também vê no link e pode anexar por lá.
      </p>
      <ul className="mt-2 space-y-1.5">
        {pending.slice(0, 5).map((bill) => (
          <li key={bill.id} className="flex items-center justify-between gap-2 rounded-2xl bg-white/80 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-primary-dark">{bill.creditor}</p>
              <p className={`text-xs ${invoiceOverdue(bill) ? "font-semibold text-red-700" : "text-slate-500"}`}>
                {brl(bill.paidAmount || bill.totalAmount)} · pago {dm(bill.invoicePendingSince)}
                {invoiceOverdue(bill) ? " · cobrando" : ""}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setAttaching(bill)}>
              Anexar
            </Button>
          </li>
        ))}
      </ul>
      {pending.length > 5 ? <p className="mt-1 text-xs text-slate-500">+{pending.length - 5} outra(s) na aba Pix.</p> : null}
      {attaching ? <AttachInvoiceModal bill={attaching} onClose={() => setAttaching(null)} /> : null}
    </Card>
  );
}
