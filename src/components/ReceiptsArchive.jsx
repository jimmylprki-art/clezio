import { useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, Loader2, Receipt, Search, Send } from "lucide-react";
import { buildArchive, filterArchive, groupByMonth, receiptFileName } from "../lib/receiptArchive.js";
import { getReceipt, listReceipts } from "../lib/receipts.js";
import { brl, monthLabel } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { ReceiptViewer } from "./Bills.jsx";
import { Button, Card, EmptyState, Input, Select } from "./ui/primitives.jsx";

const MAX_SEND = 30;
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Financeiro › Comprovantes: todos os comprovantes guardados, para achar e enviar quando precisar. */
export default function ReceiptsArchive() {
  const { bills, receivables } = useFinance();
  const [serverItems, setServerItems] = useState([]);
  const [serverState, setServerState] = useState("loading"); // loading | ok | error
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("");
  const [open, setOpen] = useState(null);
  const [sending, setSending] = useState("");

  useEffect(() => {
    let alive = true;
    listReceipts()
      .then((items) => {
        if (!alive) return;
        setServerItems(items);
        setServerState("ok");
      })
      .catch(() => alive && setServerState("error"));
    return () => {
      alive = false;
    };
  }, []);

  const all = useMemo(() => buildArchive({ bills, receivables: receivables ?? [], serverItems }), [bills, receivables, serverItems]);
  const months = useMemo(() => [...new Set(all.map((entry) => entry.date.slice(0, 7)).filter(Boolean))], [all]);
  const shown = useMemo(() => filterArchive(all, { query, month }), [all, query, month]);
  const groups = useMemo(() => groupByMonth(shown), [shown]);

  /** Junta as fotos e abre o "Compartilhar" do celular (WhatsApp, e-mail, Arquivos...). */
  const sendAll = async () => {
    const list = shown.slice(0, MAX_SEND);
    setSending(`Juntando 0 de ${list.length}…`);
    try {
      const files = [];
      for (const [index, entry] of list.entries()) {
        setSending(`Juntando ${index + 1} de ${list.length}…`);
        const photo = await getReceipt(entry.receiptId);
        const blob = await (await fetch(photo)).blob();
        files.push(new File([blob], receiptFileName(entry), { type: blob.type || "image/jpeg" }));
      }
      if (navigator.canShare?.({ files })) {
        await navigator.share({ files, title: "Comprovantes" }).catch((error) => {
          if (error?.name !== "AbortError") throw error;
        });
      } else {
        for (const file of files) {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(file);
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
        }
      }
      setSending("");
    } catch {
      setSending("Não consegui juntar os comprovantes. Confira a internet e tente de novo.");
    }
  };

  return (
    <Card>
      <div className="mb-3">
        <h2 className="text-[15px] font-bold text-primary-dark">Comprovantes</h2>
        <p className="text-[11px] text-slate-500">
          Todos os comprovantes das baixas e recebimentos, guardados no servidor. Toque para ver e enviar.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nome, categoria ou valor"
            className="pl-9"
          />
        </label>
        <Select value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Mês">
          <option value="">Todos os meses</option>
          {months.map((key) => (
            <option key={key} value={key}>
              {capitalize(monthLabel(key))}
            </option>
          ))}
        </Select>
      </div>

      {serverState === "loading" ? (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
          <Loader2 className="size-3 animate-spin" /> Buscando comprovantes antigos no servidor…
        </p>
      ) : null}
      {serverState === "error" ? (
        <p className="mt-2 text-[11px] text-amber-700">
          Sem conexão com o servidor: mostrando só os comprovantes das contas que estão no app.
        </p>
      ) : null}

      {shown.length ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {shown.length} comprovante{shown.length > 1 ? "s" : ""}
          </p>
          <Button size="sm" variant="secondary" onClick={sendAll} disabled={sending.startsWith("Juntando")}>
            {sending.startsWith("Juntando") ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {sending.startsWith("Juntando")
              ? sending
              : `Enviar ${shown.length > MAX_SEND ? `os ${MAX_SEND} mais novos` : shown.length > 1 ? `todos (${shown.length})` : ""}`}
          </Button>
        </div>
      ) : null}
      {sending && !sending.startsWith("Juntando") ? <p className="mt-1 text-xs font-semibold text-red-600">{sending}</p> : null}

      {all.length === 0 && serverState !== "loading" ? (
        <div className="mt-3">
          <EmptyState
            icon={Receipt}
            title="Nenhum comprovante ainda"
            description="Cada baixa com comprovante fica guardada aqui."
          />
        </div>
      ) : shown.length === 0 && all.length ? (
        <p className="mt-3 rounded-2xl border border-dashed border-primary/15 p-4 text-center text-xs text-slate-500">
          Nada encontrado com essa busca.
        </p>
      ) : (
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <section key={group.month}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-bold text-primary-dark">
                  {group.month === "sem-data" ? "Sem data" : capitalize(monthLabel(group.month))}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {group.paid > 0 ? `pago ${brl(group.paid)}` : ""}
                  {group.paid > 0 && group.received > 0 ? " · " : ""}
                  {group.received > 0 ? `recebido ${brl(group.received)}` : ""}
                </p>
              </div>
              <ul className="divide-y divide-primary/5 rounded-2xl bg-white ring-1 ring-primary/5">
                {group.entries.map((entry) => (
                  <li key={entry.receiptId}>
                    <button
                      type="button"
                      onClick={() => setOpen(entry)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-primary/5"
                    >
                      <span
                        className={`grid size-9 shrink-0 place-items-center rounded-xl ${
                          entry.direction === "receive" ? "bg-emerald-50 text-emerald-600" : "bg-primary/5 text-primary"
                        }`}
                      >
                        {entry.direction === "receive" ? <ArrowDownLeft className="size-4" /> : <Receipt className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-primary-dark">{entry.creditor}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {entry.date ? entry.date.split("-").reverse().join("/") : "sem data"}
                          {entry.category ? ` · ${entry.category}` : ""}
                          {entry.paidWith ? ` · ${entry.paidWith}` : ""}
                          {entry.orphan ? " · conta apagada" : ""}
                        </span>
                      </span>
                      <span className="tabular shrink-0 text-sm font-bold text-primary-dark">
                        {entry.amount > 0 ? brl(entry.amount) : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {open ? (
        <ReceiptViewer
          key={open.receiptId}
          receiptId={open.receiptId}
          title={`${open.creditor}${open.amount > 0 ? ` · ${brl(open.amount)}` : ""}`}
          fileName={receiptFileName(open)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </Card>
  );
}
