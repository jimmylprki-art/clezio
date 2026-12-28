import { useState } from "react";
import { CalendarPlus, Trash2 } from "lucide-react";
import { todayISO } from "../lib/format.js";
import { useFinance } from "../state/financeContext.js";
import { Button, Field, Input, Modal, Textarea } from "./ui/primitives.jsx";

/** Compromisso novo, vindo de uma frase ("dentista dia 13") ou em edição (com id). */
export default function EventModal({ initial, onClose, onSaved }) {
  const { actions } = useFinance();
  const [form, setForm] = useState(() => ({ title: "", date: todayISO(), time: "", notes: "", ...initial }));
  const [error, setError] = useState("");
  const update = (patch) => {
    setError("");
    setForm((current) => ({ ...current, ...patch }));
  };

  const submit = (event) => {
    event?.preventDefault?.();
    if (!form.title.trim()) return setError("Escreva o que é o compromisso.");
    if (!form.date) return setError("Escolha a data.");
    actions.saveEvent(form);
    onSaved?.(form);
    onClose();
  };

  return (
    <Modal
      open
      title={form.id ? "Editar compromisso" : "Novo compromisso"}
      description="Aviso 3 dias antes, 1 dia antes e no dia."
      onClose={onClose}
      footer={
        <>
          {form.id ? (
            <Button
              variant="ghost"
              className="mr-auto text-red-600"
              onClick={() => {
                actions.removeEvent(form.id);
                onClose();
              }}
            >
              <Trash2 className="size-4" /> Apagar
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit}>
            <CalendarPlus className="size-4" /> Salvar
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Compromisso" className="col-span-2">
          <Input value={form.title} maxLength={80} placeholder="Ex.: Dentista" onChange={(event) => update({ title: event.target.value })} />
        </Field>
        <Field label="Data">
          <Input type="date" value={form.date} onChange={(event) => update({ date: event.target.value })} />
        </Field>
        <Field label="Hora (opcional)">
          <Input type="time" value={form.time} onChange={(event) => update({ time: event.target.value })} />
        </Field>
        <Field label="Observações" className="col-span-2">
          <Textarea value={form.notes} maxLength={300} placeholder="Opcional" onChange={(event) => update({ notes: event.target.value })} />
        </Field>
        {error ? (
          <p role="alert" className="col-span-2 rounded-2xl bg-red-50 p-3 text-xs font-semibold text-red-700 ring-1 ring-red-200">
            {error}
          </p>
        ) : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
