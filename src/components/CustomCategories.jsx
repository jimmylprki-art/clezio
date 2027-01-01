import { useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, FileImage, FolderPlus, Pencil, Plus, Trash2, X } from "lucide-react";
import { DIRECTIONS, FIELD_TYPES, MAX_FIELDS, categoryNameError, formatFieldValue } from "../lib/customCategories.js";
import { duplicateMessage, findDuplicateBill } from "../lib/duplicates.js";
import { DUE_CARD, DUE_TEXT, dueTone } from "../lib/due.js";
import { billRemaining, isBillSettled } from "../lib/finance.js";
import { brl, parseMoney, round2, toISODay, uid } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { PaymentModal, PhotoButton } from "./Bills.jsx";
import SubcategoryManager from "./SubcategoryManager.jsx";
import { IMAGE_OR_PDF, isPdf, readPdf } from "../lib/pdf.js";
import { compressImage, uploadReceipt } from "../lib/receipts.js";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  MoneyInput,
  Select,
  Textarea,
} from "./ui/primitives.jsx";

const dueLabel = (iso, now = new Date()) => {
  const days = Math.round((new Date(`${iso}T00:00:00`) - new Date(toISODay(now) + "T00:00:00")) / 86_400_000);
  if (days < 0) return `atrasado ${-days} dia${days === -1 ? "" : "s"}`;
  if (days === 0) return "vence hoje";
  if (days === 1) return "vence amanhã";
  return `vence em ${days} dias`;
};

const HEADINGS = {
  pay: { title: "Eu pago", hint: "Contas que você paga, separadas por categoria.", empty: 'Ex.: "Contas de casa" ou "Contas do comércio", cada uma com os campos que você precisar.' },
  receive: { title: "Me devem", hint: "Dinheiro que te devem, separado por categoria.", empty: 'Ex.: "João me deve" ou "Clientes", cada uma com os campos que você precisar.' },
};

/**
 * Categorias criadas pela pessoa. Com `direction` ("pay" | "receive") mostra só
 * as daquele tipo — são as abas Eu pago e Me devem do Financeiro.
 */
export default function CustomCategories({ direction = null }) {
  const { customCategories: allCategories, bills, receivables, categoryTree, actions } = useFinance();
  const [editing, setEditing] = useState(null); // null | "new" | categoria
  const [subs, setSubs] = useState(false);
  const customCategories = direction ? allCategories.filter((cat) => cat.direction === direction) : allCategories;
  const heading = HEADINGS[direction] ?? { title: "Suas categorias", hint: "Crie com o nome que quiser e monte os campos de cada uma.", empty: 'Ex.: "Contas de casa", "Contas do comércio" ou "João me deve", cada uma com os campos que você precisar.' };

  const itemsOf = (category) =>
    (category.direction === "receive" ? receivables : bills).filter((item) => item.customCategoryId === category.id);

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_8rem]">
          <h2 className="text-[15px] font-bold text-primary-dark">{heading.title}</h2>
          <p className="text-xs text-slate-500">{heading.hint}</p>
        </div>
        <Button size="sm" onClick={() => setEditing("new")}>
          <FolderPlus className="size-4" /> Nova categoria
        </Button>
      </div>
      {direction === "receive" ? null : (
        <Button size="sm" variant="ghost" className="mb-3" onClick={() => setSubs(true)}>
          <Pencil className="size-3.5" /> Editar subcategorias
        </Button>
      )}
      {subs ? <SubcategoryManager onClose={() => setSubs(false)} /> : null}

      {customCategories.length === 0 ? (
        <EmptyState
          icon={FolderPlus}
          title="Nenhuma categoria criada"
          description={heading.empty}
        />
      ) : (
        <ul className="space-y-3">
          {customCategories.map((category) => (
            <CategoryCard
              key={category.id}
              category={category}
              items={itemsOf(category)}
              onEdit={() => setEditing(category)}
            />
          ))}
        </ul>
      )}

      {editing ? (
        <CategoryModal
          category={editing === "new" ? null : editing}
          initialDirection={direction ?? "pay"}
          taken={[...Object.keys(categoryTree), ...allCategories.map((cat) => cat.name)]}
          onClose={() => setEditing(null)}
          onSave={(input) => {
            if (editing === "new") actions.addCustomCategory(input);
            else actions.updateCustomCategory(editing.id, input);
            setEditing(null);
          }}
          onRemove={
            editing === "new"
              ? null
              : () => {
                  actions.removeCustomCategory(editing.id);
                  setEditing(null);
                }
          }
          itemCount={editing === "new" ? 0 : itemsOf(editing).length}
        />
      ) : null}
    </Card>
  );
}

function CategoryCard({ category, items, onEdit }) {
  const { actions } = useFinance();
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(null);
  const direction = DIRECTIONS[category.direction];
  const receiving = category.direction === "receive";
  const openItems = items.filter((item) => !isBillSettled(item));
  const openTotal = openItems.reduce((sum, item) => sum + billRemaining(item), 0);
  const late = openItems.filter((item) => dueTone(item) === "overdue").length;
  const sorted = useMemo(
    () => [...items].sort((a, b) => Number(isBillSettled(a)) - Number(isBillSettled(b)) || a.dueDate.localeCompare(b.dueDate)),
    [items],
  );

  return (
    <li className="rounded-3xl bg-slate-50/70 p-3 ring-1 ring-primary/5">
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" onClick={() => setOpen(!open)} className="min-w-0 flex-[1_1_11rem] text-left">
          <p className="flex items-center gap-2 truncate text-sm font-bold text-primary-dark">
            {receiving ? (
              <ArrowDownLeft className="size-4 shrink-0 text-emerald-600" />
            ) : (
              <ArrowUpRight className="size-4 shrink-0 text-primary" />
            )}
            <span className="truncate">{category.name}</span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <Badge tone={receiving ? "success" : "primary"}>{direction.label}</Badge>
            <span>
              {openItems.length} em aberto · {brl(openTotal)} {receiving ? "a receber" : "a pagar"}
            </span>
            {late ? <Badge tone="danger">{late} atrasado{late > 1 ? "s" : ""}</Badge> : null}
          </p>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <IconButton label="Editar categoria" onClick={onEdit}>
            <Pencil className="size-4" />
          </IconButton>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Lançar
          </Button>
        </div>
      </div>

      {open ? (
        sorted.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-primary/15 p-3 text-center text-xs text-slate-500">
            Nada lançado ainda. Toque em <strong>Lançar</strong>.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {sorted.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                category={category}
                onPay={() => setPaying(item)}
                onRemove={() => (receiving ? actions.removeReceivable(item.id) : actions.removeBill(item.id))}
              />
            ))}
          </ul>
        )
      ) : null}

      {adding ? <ItemModal category={category} onClose={() => setAdding(false)} /> : null}
      {paying ? (
        <PaymentModal
          key={paying.id}
          bill={paying}
          mode={receiving ? "receive" : "pay"}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </li>
  );
}

function ItemRow({ item, category, onPay, onRemove }) {
  const [confirm, setConfirm] = useState(false);
  const settled = isBillSettled(item);
  const tone = dueTone(item);
  const receiving = category.direction === "receive";
  const remaining = billRemaining(item);
  const shown = category.fields.filter((field) => item.extra?.[field.id] !== undefined && item.extra?.[field.id] !== "");

  return (
    <li className={`rounded-2xl bg-white p-3 ${tone ? DUE_CARD[tone] : "ring-1 ring-primary/5"} ${settled ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-primary-dark">{item.creditor}</p>
          <p className={`text-xs font-semibold ${tone ? DUE_TEXT[tone] : "text-slate-500"}`}>
            {settled ? (receiving ? "recebido" : "pago") : dueLabel(item.dueDate)} ·{" "}
            {item.dueDate.split("-").reverse().join("/")}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="tabular text-sm font-extrabold text-primary-dark">{brl(settled ? item.totalAmount : remaining)}</p>
          {item.paidAmount > 0 && !settled ? (
            <p className="text-xs text-slate-500">
              {receiving ? "recebido" : "pago"} {brl(item.paidAmount)} de {brl(item.totalAmount)}
            </p>
          ) : null}
        </div>
      </div>

      {shown.length ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          {shown.map((field) => (
            <div key={field.id} className="min-w-0">
              <dt className="truncate text-slate-500">{field.label}</dt>
              <dd className="truncate font-semibold text-slate-700">
                {field.type === "phone" ? (
                  <a className="text-primary underline" href={`tel:${String(item.extra[field.id]).replace(/[^\d+]/g, "")}`}>
                    {item.extra[field.id]}
                  </a>
                ) : (
                  formatFieldValue(field, item.extra[field.id], brl)
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {item.notes ? <p className="mt-1 text-xs text-slate-500">{item.notes}</p> : null}
      {item.photoId ? <PhotoButton photoId={item.photoId} /> : null}

      <div className="mt-2 flex items-center justify-between gap-2">
        {settled ? (
          <span className="text-xs font-semibold text-emerald-700">{receiving ? "Recebido" : "Quitado"} ✓</span>
        ) : (
          <Button size="sm" variant="secondary" onClick={onPay}>
            {receiving ? "Recebi" : "Dar baixa"}
          </Button>
        )}
        {confirm ? (
          <span className="flex items-center gap-1">
            <Button size="sm" variant="danger" onClick={onRemove}>
              Apagar
            </Button>
            <IconButton label="Cancelar" onClick={() => setConfirm(false)}>
              <X className="size-4" />
            </IconButton>
          </span>
        ) : (
          <IconButton label="Apagar item" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />
          </IconButton>
        )}
      </div>
    </li>
  );
}

/** Lançar um item: pessoa, valor, vencimento + os campos da categoria. */
function ItemModal({ category, onClose }) {
  const { actions, bills, receivables } = useFinance();
  const direction = DIRECTIONS[category.direction];
  const [form, setForm] = useState({ creditor: "", amount: "", dueDate: toISODay(), notes: "" });
  const [extra, setExtra] = useState({});
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      setPhoto(await compressImage(isPdf(file) ? (await readPdf(file, 1600)).file : file));
    } catch (err) {
      setError(err?.message || "Não consegui abrir a imagem.");
    }
  };

  const update = (patch) => {
    setError("");
    setForm((current) => ({ ...current, ...patch }));
  };
  const setField = (id, value) => {
    setError("");
    setExtra((current) => ({ ...current, [id]: value }));
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    if (busy) return;
    const totalAmount = round2(parseMoney(form.amount) ?? 0);
    if (!form.creditor.trim()) return setError(`Preencha "${direction.person}".`);
    if (!(totalAmount > 0)) return setError("Preencha o valor.");
    const input = { creditor: form.creditor.trim(), totalAmount, dueDate: form.dueDate, notes: form.notes.trim(), extra };
    const dup = findDuplicateBill(category.direction === "receive" ? receivables : bills, input);
    if (dup) {
      const text = duplicateMessage(dup).replace("Já existe um boleto igual", "Já existe um lançamento igual");
      return setError(`${text} Não lancei de novo.`);
    }
    let photoId = null;
    if (photo) {
      setBusy(true);
      try {
        photoId = await uploadReceipt(photo, { kind: "photo", creditor: input.creditor, category: category.name });
      } catch (err) {
        setBusy(false);
        return setError(err?.message || "Não consegui guardar a foto.");
      }
    }
    actions.addCustomItem(category.id, { ...input, photoId });
    onClose();
  };

  return (
    <Modal
      open
      title={`Lançar em ${category.name}`}
      description={category.direction === "receive" ? "Valor que alguém te deve." : "Conta que você vai pagar (aparece também em Contas)."}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy}>
            <Plus className="size-4" /> {busy ? "Enviando…" : "Lançar"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={direction.person} className="sm:col-span-2">
          <Input autoFocus value={form.creditor} onChange={(event) => update({ creditor: event.target.value })} />
        </Field>
        <Field label="Valor (R$)">
          <MoneyInput value={form.amount} onChange={(amount) => update({ amount })} />
        </Field>
        <Field label={category.direction === "receive" ? "Receber até" : "Vencimento"}>
          <Input type="date" value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
        </Field>

        {category.fields.map((field) => (
          <CustomFieldInput key={field.id} field={field} value={extra[field.id]} onChange={(value) => setField(field.id, value)} />
        ))}

        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(event) => update({ notes: event.target.value })} placeholder="Opcional" />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <input ref={fileRef} type="file" accept={IMAGE_OR_PDF} className="hidden" onChange={pick} />
          {photo ? <img src={photo} alt="Foto anexada" className="size-14 rounded-xl object-cover ring-1 ring-primary/10" /> : null}
          <Button size="sm" variant="secondary" className="h-auto! min-h-9 min-w-0 py-1.5 whitespace-normal!" onClick={() => fileRef.current?.click()}>
            <FileImage className="size-4" /> {photo ? "Trocar foto" : "Anexar foto (nota ou recibo)"}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="rounded-2xl bg-red-50 p-3 text-xs font-semibold text-red-700 ring-1 ring-red-200 sm:col-span-2">
            {error}
          </p>
        ) : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function CustomFieldInput({ field, value, onChange }) {
  if (field.type === "bool") {
    return (
      <label className="flex items-center gap-2 self-end rounded-2xl bg-slate-50 p-3 text-sm font-semibold text-slate-700">
        <input type="checkbox" className="size-4" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked)} />
        {field.label}
      </label>
    );
  }
  const common = { value: value ?? "", onChange: (event) => onChange(event.target.value) };
  return (
    <Field label={field.label}>
      {field.type === "money" ? (
        <MoneyInput value={value ?? ""} onChange={onChange} />
      ) : field.type === "date" ? (
        <Input type="date" {...common} />
      ) : field.type === "number" ? (
        <Input inputMode="decimal" {...common} />
      ) : field.type === "phone" ? (
        <Input type="tel" inputMode="tel" autoComplete="off" {...common} />
      ) : (
        <Input {...common} />
      )}
    </Field>
  );
}

/** Criar/editar categoria: nome, tipo e os campos. */
function CategoryModal({ category, initialDirection = "pay", taken, onClose, onSave, onRemove, itemCount }) {
  const [name, setName] = useState(category?.name ?? "");
  const [direction, setDirection] = useState(category?.direction ?? initialDirection);
  const [fields, setFields] = useState(() => category?.fields ?? []);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const addField = () => setFields((list) => [...list, { id: uid("field"), label: "", type: "text" }]);
  const changeField = (id, patch) => setFields((list) => list.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  const dropField = (id) => setFields((list) => list.filter((field) => field.id !== id));

  const save = (event) => {
    event?.preventDefault?.();
    const problem = categoryNameError(name, taken, category?.name ?? "");
    if (problem) return setError(problem);
    if (fields.some((field) => !field.label.trim())) return setError("Dê um nome para cada campo (ou apague o campo vazio).");
    onSave({ name, direction, fields });
  };

  return (
    <Modal
      open
      title={category ? "Editar categoria" : "Nova categoria"}
      description="Todo item já vem com pessoa, valor e vencimento. Adicione os outros campos que precisar."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save}>Salvar</Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <Field label="Nome da categoria">
          <Input
            autoFocus={!category}
            value={name}
            maxLength={40}
            placeholder="Ex.: Contas de casa, Comércio, João me deve"
            onChange={(event) => {
              setError("");
              setName(event.target.value);
            }}
          />
        </Field>

        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">Tipo</p>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(DIRECTIONS).map(([id, info]) => (
              <button
                key={id}
                type="button"
                disabled={Boolean(category)}
                onClick={() => setDirection(id)}
                className={`rounded-2xl p-3 text-left text-xs ring-1 transition disabled:opacity-60 ${
                  direction === id ? "bg-primary/10 font-bold text-primary ring-primary/40" : "bg-white text-slate-600 ring-primary/10"
                }`}
              >
                <span className="block text-sm">{info.label}</span>
                {id === "pay" ? "Contas que você paga: viram boletos com alarme." : "Dinheiro que te devem: lembrete e recebimento."}
              </button>
            ))}
          </div>
          {category ? <p className="mt-1 text-xs text-slate-500">O tipo não muda depois de criar.</p> : null}
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">Campos extras</p>
          <ul className="space-y-2">
            {fields.map((field) => (
              <li key={field.id} className="flex items-end gap-2">
                <Field label="Nome do campo" className="flex-1">
                  <Input
                    value={field.label}
                    maxLength={30}
                    placeholder="Ex.: Telefone, Parcelas, Endereço"
                    onChange={(event) => {
                      setError("");
                      changeField(field.id, { label: event.target.value });
                    }}
                  />
                </Field>
                <Field label="Tipo" className="w-32">
                  <Select value={field.type} onChange={(event) => changeField(field.id, { type: event.target.value })}>
                    {FIELD_TYPES.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <IconButton label="Apagar campo" onClick={() => dropField(field.id)} className="mb-0.5">
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
          {fields.length < MAX_FIELDS ? (
            <Button size="sm" variant="subtle" className="mt-2" onClick={addField}>
              <Plus className="size-4" /> Adicionar campo
            </Button>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="rounded-2xl bg-red-50 p-3 text-xs font-semibold text-red-700 ring-1 ring-red-200">
            {error}
          </p>
        ) : null}

        {onRemove ? (
          <div className="rounded-2xl border border-dashed border-red-200 p-3">
            {confirmRemove ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs text-red-700">
                  Apaga a categoria{itemCount ? ` e os ${itemCount} item(ns) lançados nela` : ""}. Não dá para desfazer.
                </p>
                <Button size="sm" variant="danger" onClick={onRemove}>
                  Apagar categoria
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                  Cancelar
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirmRemove(true)}>
                <Trash2 className="size-4" /> Apagar categoria
              </Button>
            )}
          </div>
        ) : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
