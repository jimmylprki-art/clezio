import { moneyText } from "../lib/moneyMask.js";
import { useEffect, useMemo, useState } from "react";
import { BellRing, CheckCircle2, ChevronDown, ChevronUp, Copy, FileImage, Pencil, Plus, RefreshCw, Repeat, Send, Trash2, Truck, UserRound, Users, Wallet } from "lucide-react";
import { BILL_STATUS_LABELS, billRemaining, billStatus, isBillSettled } from "../lib/finance.js";
import { brl, currentMonthKey, dayLabel, dueLabel, parseMoney, todayISO } from "../lib/format.js";
import {
  FREQUENCIES,
  PAYMENT_METHODS,
  PERSON_KINDS,
  PIX_KEY_TYPES,
  WEEKDAYS,
  isTeamBill,
  paymentHistory,
  personSummary,
  recurrenceLabel,
  teamTotals,
} from "../lib/team.js";
import { useFinance } from "../state/financeContext.js";
import { DUE_CARD, DUE_TEXT, dueTone } from "../lib/due.js";
import { BarcodeBox, ReceiptChips } from "./Bills.jsx";
import { InvoiceStatus, PendingInvoicesCard } from "./Invoices.jsx";
import { checkPin } from "../lib/pin.js";
import { PaymentModal } from "./Bills.jsx";
import { Badge, Button, Card, EmptyState, Field, Hero, IconButton, Input, Modal, Money, MoneyInput, Segmented, Select, Textarea } from "./ui/primitives.jsx";

const STATUS_TONE = { pending: "sky", partial: "warn", paid: "success" };
const kindLabel = (kind) => PERSON_KINDS.find((k) => k.id === kind)?.label ?? "Funcionário";
const KIND_TONE = { employee: "primary", freelancer: "sky", supplier: "warn" };
const methodLabel = (method) => PAYMENT_METHODS.find((m) => m.id === method)?.label ?? "Pix";
const FILTERS = [
  { id: "all", label: "Todos" },
  { id: "team", label: "Equipe" },
  { id: "supplier", label: "Fornecedores" },
];
const pixLabel = (type) => PIX_KEY_TYPES.find((t) => t.id === type)?.label ?? "Pix";

/** "2026-12-05T10:00:00" → "05/12/2026 às 10:00" */
function stampLabel(stamp) {
  if (!stamp) return "antes do histórico";
  const [day, time = ""] = String(stamp).split("T");
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}${time ? ` às ${time.slice(0, 5)}` : ""}`;
}

/** Instante em UTC (ISO com Z) → "06/12/2026 às 13:30" no horário do aparelho. */
function instantLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Faixa de sincronização dos lançamentos do link: botão + "atualizado às". */
/**
 * Chave Pix nova enviada pelo link para alguém já cadastrado. Não troca
 * sozinha: quem recebe o Pix só muda quando o dono confere e aceita (com a
 * senha do app, se houver), porque é o golpe mais comum de troca de chave.
 */
function KeyChanges() {
  const { state, settings, actions } = useFinance();
  const [asking, setAsking] = useState(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const list = state.keyChanges ?? [];
  if (!list.length) return null;

  const accept = async () => {
    if (settings.pin && !(await checkPin(pin, settings.pin))) {
      setPin("");
      setError("Senha errada.");
      return;
    }
    actions.resolveKeyChange(asking.id, true);
    setAsking(null);
    setPin("");
    setError("");
  };

  return (
    <Card className="bg-amber-50 ring-amber-200">
      <p className="text-[15px] font-bold text-amber-900">Chave Pix nova enviada pelo link</p>
      <p className="text-xs text-amber-800">Confira com a pessoa antes de aceitar. Até lá, vale a chave de antes.</p>
      <ul className="mt-2 space-y-2">
        {list.map((change) => (
          <li key={change.id} className="rounded-2xl bg-white/80 p-3 text-xs">
            <p className="text-sm font-semibold text-primary-dark">{change.personName}</p>
            <p className="text-slate-500">Antes: {change.oldKey || "sem chave"}</p>
            <p className="font-semibold text-amber-900">Nova: {change.pixKey}</p>
            <p className="text-slate-500">Enviada por {change.submittedBy || "funcionário"}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => { setError(""); setAsking(change); }}>
                Aceitar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => actions.resolveKeyChange(change.id, false)}>
                Recusar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {asking ? (
        <Modal
          open
          title={`Trocar a chave de ${asking.personName}?`}
          description={`Os próximos Pix para ${asking.personName} vão para ${asking.pixKey}.`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAsking(null)}>
                Cancelar
              </Button>
              <Button onClick={accept} disabled={Boolean(settings.pin) && pin.length < 4}>
                Trocar a chave
              </Button>
            </>
          }
        >
          {settings.pin ? (
            <Field label="Senha do app">
              <Input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} />
            </Field>
          ) : null}
          {error ? <p className="text-xs font-semibold text-red-600">{error}</p> : null}
        </Modal>
      ) : null}
    </Card>
  );
}

function SyncBar() {
  const { external } = useFinance();
  const { configured, status, syncNow } = external;

  // Abriu a aba Equipe: busca na hora.
  useEffect(() => {
    if (configured) syncNow({ auto: true });
  }, [configured, syncNow]);

  if (!configured || status.notOwner) return null;
  const time = status.lastSync
    ? new Date(status.lastSync).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2 ring-1 ring-primary/5">
      <p className={`min-w-0 text-xs ${status.error ? "font-semibold text-red-600" : "text-slate-500"}`}>
        {status.syncing
          ? "Buscando lançamentos do link…"
          : status.error
            ? status.error
            : time
              ? `Lançamentos do link atualizados às ${time}${status.imported ? ` · ${status.imported} novo(s)` : ""}`
              : "Lançamentos do link: sincronizando…"}
      </p>
      <Button size="sm" variant="secondary" onClick={() => syncNow()} disabled={status.syncing} className="shrink-0">
        <RefreshCw className={`size-3.5 ${status.syncing ? "animate-spin" : ""}`} /> Sincronizar
      </Button>
    </div>
  );
}

export default function Team() {
  const { people, bills, actions } = useFinance();
  const [editing, setEditing] = useState(null); // null | "new" | person
  const [openId, setOpenId] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [filter, setFilter] = useState("all");
  const [photoBill, setPhotoBill] = useState(null);
  const [confirmAsk, setConfirmAsk] = useState(null); // { title, message, label, onYes }

  const monthKey = currentMonthKey();
  const totals = useMemo(() => teamTotals(people, bills, monthKey), [people, bills, monthKey]);
  const pendingBy = useMemo(() => {
    const open = bills.filter((bill) => isTeamBill(bill) && !isBillSettled(bill));
    const sum = (category) =>
      open.filter((bill) => bill.category === category).reduce((total, bill) => total + billRemaining(bill), 0);
    return { team: sum("Equipe"), suppliers: sum("Fornecedores") };
  }, [bills]);
  // Contas em aberto de quem saiu do cadastro: continuam no total, então aparecem aqui também.
  const orphans = useMemo(() => {
    const ids = new Set(people.map((person) => person.id));
    return bills.filter((bill) => isTeamBill(bill) && !isBillSettled(bill) && !ids.has(bill.payeeId));
  }, [people, bills]);
  const sorted = useMemo(
    () =>
      people
        .filter((person) => filter === "all" || (filter === "supplier" ? person.kind === "supplier" : person.kind !== "supplier"))
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "pt-BR")),
    [people, filter],
  );

  return (
    <div className="space-y-4">
      <Hero
        eyebrow="Equipe e fornecedores · falta pagar"
        value={totals.pending}
        caption={
          <>
            {totals.pendingPeople
              ? `${totals.pendingPeople} pessoa(s) com Pix pendente${totals.overdue ? ` · ${totals.overdue} em atraso` : ""}`
              : "Ninguém com pagamento pendente"}{" "}
            · pago neste mês <Money value={totals.paidInMonth} className="font-semibold text-white" />
          </>
        }
        action={
          <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Cadastrar
          </Button>
        }
        stats={[
          { label: "Equipe", value: pendingBy.team },
          { label: "Fornecedores", value: pendingBy.suppliers },
        ]}
      />

      <SyncBar />
      <KeyChanges />
      <PendingInvoicesCard />

      {people.length ? (
        <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      ) : null}

      {sorted.length === 0 ? (
        <EmptyState
          icon={Users}
          title={people.length ? "Ninguém neste filtro" : "Ninguém cadastrado"}
          description="Cadastre funcionários, freelancers e fornecedores com a chave Pix. Contas lançadas pelo link também aparecem aqui."
          action={
            <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>
              <Plus className="size-4" /> Adicionar pessoa
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2">
          {sorted.map((person) => (
            <PersonCard
              key={person.id}
              person={person}
              bills={bills}
              monthKey={monthKey}
              open={openId === person.id}
              onToggle={() => setOpenId((current) => (current === person.id ? null : person.id))}
              onEdit={() => setEditing(person)}
              onPay={setPayTarget}
              onPhoto={setPhotoBill}
              onConfirm={setConfirmAsk}
              actions={actions}
            />
          ))}
        </ul>
      )}

      {orphans.length ? (
        <section className="rounded-3xl bg-white p-4 ring-1 ring-primary/5 sm:p-5">
          <p className="text-[15px] font-bold text-primary-dark">Sem cadastro · ainda em aberto</p>
          <p className="mt-0.5 mb-3 text-xs text-slate-500">Contas de pessoas removidas que entram no total acima.</p>
          <div className="space-y-3">
            {orphans.map((bill) => (
              <div key={bill.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="truncate text-xs font-semibold text-primary-dark">{bill.creditor}</p>
                  <IconButton
                    label="Excluir pagamento"
                    className="size-8 rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600"
                    onClick={() =>
                      setConfirmAsk({
                        title: "Excluir este pagamento?",
                        message: `${bill.creditor} · ${brl(bill.totalAmount)} sai do histórico.`,
                        label: "Excluir",
                        onYes: () => actions.removeBill(bill.id),
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
                <ul>
                  <PendingRow bill={bill} person={null} onPay={() => setPayTarget(bill)} onPhoto={setPhotoBill} />
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <PersonFormModal
        key={editing === "new" ? "new" : (editing?.id ?? "closed")}
        person={editing === "new" ? null : editing}
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        onSave={(data) => {
          if (editing === "new") {
            const id = actions.addPerson(data);
            setOpenId(id);
          } else {
            actions.updatePerson(editing.id, data);
          }
          setEditing(null);
        }}
      />
      <PaymentModal
        key={payTarget?.id ?? "none"}
        bill={payTarget}
        title={payTarget?.paymentMethod && payTarget.paymentMethod !== "pix" ? "Registrar pagamento" : "Registrar Pix pago"}
        onClose={() => setPayTarget(null)}
      />
      <PhotoModal key={photoBill?.id ?? "none-photo"} bill={photoBill} onClose={() => setPhotoBill(null)} />
      <Modal
        open={Boolean(confirmAsk)}
        title={confirmAsk?.title ?? ""}
        description={confirmAsk?.message ?? ""}
        onClose={() => setConfirmAsk(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmAsk(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                confirmAsk?.onYes();
                setConfirmAsk(null);
              }}
            >
              {confirmAsk?.label ?? "Confirmar"}
            </Button>
          </>
        }
      />
    </div>
  );
}

function PersonCard({ person, bills, monthKey, open, onToggle, onEdit, onPay, onPhoto, onConfirm, actions }) {
  const summary = useMemo(() => personSummary(person, bills, monthKey), [person, bills, monthKey]);
  const recurrence = recurrenceLabel(person);
  const pending = summary.bills.filter((bill) => !isBillSettled(bill));
  // O cartão inteiro fica vermelho se algum pagamento venceu ou vence em até 3 dias.
  const tones = pending.map((bill) => dueTone(bill));
  const tone = tones.includes("overdue") ? "overdue" : tones.includes("today") ? "today" : tones.includes("soon") ? "soon" : null;

  return (
    <li className={`rounded-3xl p-4 ${tone ? DUE_CARD[tone] : "bg-white ring-1 ring-primary/5"}`}>
      <button type="button" onClick={onToggle} className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={open}>
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
            {person.kind === "supplier" ? <Truck className="size-5" aria-hidden /> : <UserRound className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-sm font-bold text-primary-dark">{person.name}</p>
              <Badge tone={KIND_TONE[person.kind] ?? "primary"}>{kindLabel(person.kind)}</Badge>
              {person.active ? null : <Badge>inativo</Badge>}
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {[person.role, person.pixKey ? `Pix ${pixLabel(person.pixKeyType)}: ${person.pixKey}` : "sem chave Pix"].filter(Boolean).join(" · ")}
            </p>
            {recurrence ? (
              <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                <Repeat className="size-3" /> {recurrence} · {brl(person.agreedAmount)}
              </p>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <Money value={summary.pending} className={`block text-base font-extrabold ${summary.pending > 0 ? "text-primary-dark" : "text-emerald-600"}`} />
          <p className={`text-xs font-bold ${tone ? DUE_TEXT[tone] : "text-slate-500"}`}>
            {summary.overdue ? `${summary.overdue} em atraso` : tone === "today" ? "vence hoje" : summary.pending > 0 ? "falta pagar" : "em dia"}
          </p>
          {open ? <ChevronUp className="ml-auto mt-1 size-4 text-slate-500" /> : <ChevronDown className="ml-auto mt-1 size-4 text-slate-500" />}
        </div>
      </button>

      {open ? (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Info label="Falta pagar" value={brl(summary.pending)} />
            <Info label="Pago no mês" value={brl(summary.paidInMonth)} />
            {person.document ? <Info label="CPF/CNPJ" value={person.document} /> : null}
            {person.phone ? <Info label="Telefone" value={person.phone} /> : null}
          </div>
          {person.notes ? <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">{person.notes}</p> : null}

          <NewPaymentForm person={person} onAdd={(input) => actions.addTeamPayment(person.id, input)} />

          {pending.length ? (
            <section>
              <p className="mb-2 text-xs font-bold text-primary-dark">Falta pagar</p>
              <ul className="space-y-2">
                {pending.map((bill) => (
                  <PendingRow key={bill.id} bill={bill} person={person} onPay={() => onPay(bill)} onPhoto={() => onPhoto(bill)} />
                ))}
              </ul>
            </section>
          ) : null}

          <History bills={summary.bills} person={person} onReopen={actions.reopenBill} onDelete={actions.removeBill} onPhoto={onPhoto} onConfirm={onConfirm} />

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <Button size="sm" variant="secondary" onClick={onEdit}>
              <Pencil className="size-4" /> Editar cadastro
            </Button>
            <IconButton
              label="Remover pessoa"
              className="size-9 hover:bg-red-50 hover:text-red-600"
              onClick={() =>
                onConfirm({
                  title: `Remover ${person.name}?`,
                  message: "O histórico de pagamentos continua guardado em Boletos.",
                  label: "Remover",
                  onYes: () => actions.removePerson(person.id),
                })
              }
            >
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function Info({ label, value }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-3 py-2">
      <p className="text-xs font-semibold text-slate-500 uppercase">{label}</p>
      <p className="truncate font-semibold text-slate-700">{value}</p>
    </div>
  );
}

function ExternalInfo({ bill, person, onPhoto }) {
  const [copied, setCopied] = useState("");
  const meta = bill.externalMeta;
  if (!meta) return null;
  // Para pagar, vale a chave do SEU cadastro; a do lançamento só se não houver.
  const registeredKey = person?.pixKey ?? "";
  const submittedKey = meta.pixKey ?? "";
  const pixKey = registeredKey || submittedKey;
  const keyDiffers = Boolean(registeredKey && submittedKey && registeredKey.trim() !== submittedKey.trim());
  const code = meta.method === "boleto" ? meta.boletoCode : meta.method === "pix" ? pixKey : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("copiado!");
    } catch {
      setCopied("não deu para copiar — selecione o texto");
    }
    setTimeout(() => setCopied(""), 2500);
  };
  return (
    <div className="mt-1 space-y-1">
      <p className="inline-flex items-center gap-1 text-xs text-slate-500">
        <Send className="size-3" /> lançado por {meta.submittedBy || "funcionário"} em {instantLabel(meta.createdAt)}
        {" · "}
        {methodLabel(meta.method)}
      </p>
      <div className="flex flex-wrap gap-1">
        {code ? (
          <button
            type="button"
            onClick={copy}
            className="inline-flex max-w-full items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-primary ring-1 ring-primary/10"
          >
            <Copy className="size-3 shrink-0" />
            <span className="truncate select-all">{copied || `${meta.method === "boleto" ? "Boleto" : "Pix"}: ${code}`}</span>
          </button>
        ) : null}
        {meta.hasPhoto ? (
          <button
            type="button"
            onClick={onPhoto}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-primary ring-1 ring-primary/10"
          >
            <FileImage className="size-3" /> Ver nota
          </button>
        ) : null}
      </div>
      {keyDiffers ? (
        <p className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">
          Atenção: o lançamento trouxe outra chave Pix ({submittedKey}). Confira antes de pagar — a do cadastro é a mostrada acima.
        </p>
      ) : null}
    </div>
  );
}

function PendingRow({ bill, person, onPay, onPhoto }) {
  const isPix = !bill.paymentMethod || bill.paymentMethod === "pix";
  const tone = dueTone(bill);
  const { actions } = useFinance();
  return (
    <li className={`rounded-2xl px-3 py-2 ${tone === "overdue" || tone === "today" ? "bg-red-100 ring-1 ring-red-300" : tone === "soon" ? "bg-rose-50 ring-1 ring-rose-200" : "bg-slate-50"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-slate-700">{bill.notes || "Pagamento"}</p>
          <p className={`inline-flex items-center gap-1 text-xs font-bold ${tone ? DUE_TEXT[tone] : "text-slate-500"}`}>
            <BellRing className="size-3" /> {dueLabel(bill.dueDate)} · {brl(billRemaining(bill))}
          </p>
        </div>
        <Button size="sm" variant="success" onClick={onPay} className="shrink-0">
          <CheckCircle2 className="size-4" /> {isPix ? "Pix pago" : "Pago"}
        </Button>
      </div>
      <ExternalInfo bill={bill} person={person} onPhoto={onPhoto} />
      {bill.paymentMethod === "boleto" && !bill.externalMeta?.boletoCode ? (
        <BarcodeBox key={bill.barcode} bill={bill} onSave={(barcode) => actions.updateBill(bill.id, { barcode })} />
      ) : null}
    </li>
  );
}

/** Foto da nota: buscada no servidor só quando aberta; não fica salva no aparelho. */
function PhotoModal({ bill, onClose }) {
  const { external } = useFinance();
  const getPhoto = external.getPhoto;
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState("");
  const externalId = bill?.externalId;

  useEffect(() => {
    if (!externalId) return undefined;
    let alive = true;
    getPhoto(externalId)
      .then((value) => alive && setPhoto(value))
      .catch(() => alive && setError("Não consegui buscar a foto. Confira a conexão e a chave em Preferências."));
    return () => {
      alive = false;
    };
  }, [externalId, getPhoto]);

  return (
    <Modal open={Boolean(bill)} title="Nota" description={bill ? `${bill.creditor} · ${brl(bill.totalAmount)}` : ""} onClose={onClose}>
      {photo ? (
        <img src={photo} alt={`Nota de ${bill?.creditor ?? ""}`} className="w-full rounded-2xl ring-1 ring-slate-200" />
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">{error || "Carregando…"}</p>
      )}
    </Modal>
  );
}

function History({ bills, person, onReopen, onDelete, onPhoto, onConfirm }) {
  if (!bills.length) {
    return <p className="text-xs text-slate-500">Nenhum pagamento registrado ainda.</p>;
  }
  return (
    <section>
      <p className="mb-2 text-xs font-bold text-primary-dark">Histórico</p>
      <ul className="space-y-2">
        {bills.map((bill) => {
          const status = billStatus(bill);
          const history = paymentHistory(bill);
          return (
            <li key={bill.id} className="rounded-2xl ring-1 ring-slate-100 px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-700">{bill.notes || "Pagamento"}</p>
                  <p className="text-xs text-slate-500">vence {dayLabel(bill.dueDate)} · {brl(bill.totalAmount)}</p>
                </div>
                <Badge tone={STATUS_TONE[status]}>{BILL_STATUS_LABELS[status]}</Badge>
              </div>
              {status === "paid" ? <ExternalInfo bill={bill} person={person} onPhoto={() => onPhoto(bill)} /> : null}
              {history.length ? (
                <ul className="mt-1 space-y-0.5">
                  {history.map((payment, index) => (
                    <li key={index} className="flex justify-between text-xs text-emerald-700">
                      <span>
                        {bill.paymentMethod && bill.paymentMethod !== "pix" ? "Pago" : "Pix registrado"} {stampLabel(payment.date)}
                      </span>
                      <span className="font-semibold">{brl(payment.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <ReceiptChips bill={bill} />
              <InvoiceStatus bill={bill} />
              <div className="mt-1 flex items-center justify-end gap-1">
                {status === "pending" ? null : (
                  <button
                    type="button"
                    className="tap text-xs font-semibold text-slate-500 hover:text-primary"
                    onClick={() =>
                      onConfirm({
                        title: "Desfazer as baixas?",
                        message: "O pagamento volta para \"falta pagar\" e os Pix registrados dele são apagados.",
                        label: "Desfazer",
                        onYes: () => onReopen(bill.id),
                      })
                    }
                  >
                    desfazer baixas
                  </button>
                )}
                <IconButton
                  label="Excluir pagamento"
                  className="size-7 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
                  onClick={() =>
                    onConfirm({
                      title: "Excluir este pagamento?",
                      message: `${bill.creditor} · ${brl(bill.totalAmount)} sai do histórico.`,
                      label: "Excluir",
                      onYes: () => onDelete(bill.id),
                    })
                  }
                >
                  <Trash2 className="size-3.5" />
                </IconButton>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NewPaymentForm({ person, onAdd }) {
  const [amount, setAmount] = useState(() => moneyText(person.agreedAmount));
  const [dueDate, setDueDate] = useState(() => todayISO());
  const [description, setDescription] = useState("");
  const value = parseMoney(amount) ?? 0;

  return (
    <form
      className="space-y-2 rounded-2xl bg-primary/5 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!(value > 0)) return;
        onAdd({ amount: value, dueDate, description: description.trim() || (person.kind === "freelancer" ? "Serviço" : "Pagamento") });
        setDescription("");
      }}
    >
      <p className="text-xs font-bold text-primary-dark">Novo pagamento</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Valor (R$)">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Vencimento">
          <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </Field>
      </div>
      <Field label="Descrição">
        <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Salário dezembro, Diária 05/12…" />
      </Field>
      <Button type="submit" size="sm" disabled={!(value > 0)} className="w-full">
        <Wallet className="size-4" /> Lançar {value > 0 ? brl(value) : ""}
      </Button>
    </form>
  );
}

const EMPTY_PERSON = {
  name: "",
  kind: "employee",
  role: "",
  pixKeyType: "cpf",
  pixKey: "",
  document: "",
  phone: "",
  agreedAmount: "",
  notes: "",
  active: true,
  recurring: false,
  frequency: "monthly",
  paymentDay: 5,
  weekday: 5,
  weekdays: [1, 2, 3, 4, 5],
  preferredMethod: "pix",
  requiresInvoice: false,
  invoiceExempt: false,
};

function PersonFormModal({ person, open, onClose, onSave }) {
  const [form, setForm] = useState(() =>
    person
      ? { ...EMPTY_PERSON, ...person, agreedAmount: moneyText(person.agreedAmount) }
      : EMPTY_PERSON,
  );
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const toggleWeekday = (day) =>
    update({ weekdays: form.weekdays.includes(day) ? form.weekdays.filter((d) => d !== day) : [...form.weekdays, day].sort() });

  const amount = parseMoney(form.agreedAmount) ?? 0;
  const dayInvalid = form.frequency === "monthly" && !(Number(form.paymentDay) >= 1 && Number(form.paymentDay) <= 31 && Number.isInteger(Number(form.paymentDay)));
  const recurringInvalid =
    form.recurring && (!(amount > 0) || (form.frequency === "daily" && form.weekdays.length === 0) || dayInvalid);
  const canSave = form.name.trim() && !recurringInvalid;

  const submit = (event) => {
    event.preventDefault();
    if (!canSave) return;
    onSave({ ...form, name: form.name.trim(), agreedAmount: amount });
  };

  return (
    <Modal
      open={open}
      title={person ? "Editar cadastro" : "Novo cadastro"}
      description="Funcionário, freelancer ou fornecedor. Os dados ficam só no seu app."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={!canSave}>
            Salvar
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Nome">
          <Input required autoFocus value={form.name} onChange={(event) => update({ name: event.target.value })} placeholder="Ana Souza" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Tipo">
            <Select value={form.kind} onChange={(event) => update({ kind: event.target.value })}>
              {PERSON_KINDS.map((kind) => (
                <option key={kind.id} value={kind.id}>
                  {kind.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={form.kind === "supplier" ? "O que fornece" : "Função"}>
            <Input
              value={form.role}
              onChange={(event) => update({ role: event.target.value })}
              placeholder={form.kind === "supplier" ? "Verduras, carnes, manutenção…" : "Atendimento, entregas…"}
            />
          </Field>
        </div>
        <div>
          <Field label="Forma de pagamento preferida">
            <Select value={form.preferredMethod} onChange={(event) => update({ preferredMethod: event.target.value })}>
              {PAYMENT_METHODS.map((method) => (
                <option key={method.id} value={method.id}>
                  {method.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-[2fr_3fr] gap-2">
          <Field label="Tipo de chave Pix">
            <Select value={form.pixKeyType} onChange={(event) => update({ pixKeyType: event.target.value })}>
              {PIX_KEY_TYPES.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Chave Pix">
            <Input value={form.pixKey} onChange={(event) => update({ pixKey: event.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="CPF/CNPJ">
            <Input inputMode="numeric" value={form.document} onChange={(event) => update({ document: event.target.value })} />
          </Field>
          <Field label="Telefone">
            <Input type="tel" value={form.phone} onChange={(event) => update({ phone: event.target.value })} />
          </Field>
        </div>
        <Field label="Valor combinado (R$)" hint="Sugerido ao lançar um pagamento e usado na recorrência.">
          <MoneyInput value={form.agreedAmount} onChange={(agreedAmount) => update({ agreedAmount })} placeholder="1.500,00" />
        </Field>

        <label className="flex items-start justify-between gap-3 rounded-2xl bg-slate-50 p-3 text-sm font-semibold text-primary-dark">
          <span>
            Exige nota fiscal
            <span className="block text-xs font-normal text-slate-500">
              Todo pagamento pede a nota. Sem ela, só com a senha, e o Clézio avisa até a nota chegar.
              {form.kind === "supplier" ? "" : " Desmarque para quem não emite nota."}
            </span>
          </span>
          <input type="checkbox" className="mt-1 size-5 accent-primary" checked={form.kind === "supplier" ? Boolean(form.requiresInvoice) : !form.invoiceExempt} onChange={(event) => update(form.kind === "supplier" ? { requiresInvoice: event.target.checked } : { invoiceExempt: !event.target.checked })} />
        </label>

        <div className="space-y-3 rounded-2xl bg-slate-50 p-3">
          <label className="flex min-h-9 items-center justify-between gap-3 text-sm font-semibold text-primary-dark">
            <span className="inline-flex items-center gap-2">
              <Repeat className="size-4" /> Pagamento recorrente
            </span>
            <input type="checkbox" className="size-5 accent-primary" checked={form.recurring} onChange={(event) => update({ recurring: event.target.checked })} />
          </label>
          {form.recurring ? (
            <>
              <div className="flex gap-1 rounded-2xl bg-white p-1 ring-1 ring-primary/5">
                {FREQUENCIES.map((frequency) => (
                  <button
                    key={frequency.id}
                    type="button"
                    onClick={() => update({ frequency: frequency.id })}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition ${form.frequency === frequency.id ? "bg-primary text-white" : "text-slate-500 hover:text-primary"}`}
                  >
                    {frequency.label}
                  </button>
                ))}
              </div>
              {form.frequency === "monthly" ? (
                <Field label="Dia do pagamento" hint="Dia 31 em mês de 30 dias vira o último dia do mês.">
                  <Input type="number" min="1" max="31" value={form.paymentDay} onChange={(event) => update({ paymentDay: event.target.value })} />
                </Field>
              ) : null}
              {form.frequency === "weekly" ? (
                <Field label="Dia da semana">
                  <Select value={form.weekday} onChange={(event) => update({ weekday: Number(event.target.value) })}>
                    {WEEKDAYS.map((day) => (
                      <option key={day.id} value={day.id}>
                        {day.long}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              {form.frequency === "daily" ? (
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-600">Dias trabalhados</p>
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAYS.map((day) => {
                      const on = form.weekdays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleWeekday(day.id)}
                          className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${on ? "bg-primary text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"}`}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              <p className="text-xs text-slate-500">
                O app cria cada pagamento sozinho a partir de hoje e toca o alarme até você registrar o Pix como pago. Mudar o dia ou pausar remove os próximos pagamentos automáticos ainda não pagos.
              </p>
              {recurringInvalid ? (
                <p className="text-xs font-semibold text-red-600">
                  {!(amount > 0)
                    ? "Informe o valor combinado para a recorrência."
                    : dayInvalid
                      ? "O dia do pagamento vai de 1 a 31."
                      : "Marque pelo menos um dia trabalhado."}
                </p>
              ) : null}
            </>
          ) : null}
        </div>

        <label className="flex min-h-9 items-center gap-2 text-xs font-semibold text-slate-600">
          <input type="checkbox" className="size-4 accent-primary" checked={form.active} onChange={(event) => update({ active: event.target.checked })} />
          Ativo (desmarque para pausar a recorrência sem apagar o cadastro)
        </label>
        <Field label="Observações">
          <Textarea value={form.notes} onChange={(event) => update({ notes: event.target.value })} placeholder="Banco, combinado, horários…" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
