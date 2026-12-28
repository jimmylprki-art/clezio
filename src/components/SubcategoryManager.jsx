import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { normName } from "../lib/duplicates.js";
import { useFinance } from "../state/financeContext.js";
import { Button, Field, IconButton, Input, Modal, Select } from "./ui/primitives.jsx";

/** Criar, renomear e apagar as subcategorias de qualquer categoria. */
export default function SubcategoryManager({ onClose }) {
  const { categoryTree, actions } = useFinance();
  const names = Object.keys(categoryTree);
  const [category, setCategory] = useState(names[0]);
  const [adding, setAdding] = useState("");
  const [editing, setEditing] = useState(null); // { from, to }
  const [error, setError] = useState("");
  const list = categoryTree[category] ?? [];

  const clean = (value) => value.replace(/\s+/g, " ").trim().slice(0, 40);
  const taken = (name, except) => list.some((item) => item !== except && normName(item) === normName(name));

  const add = (event) => {
    event.preventDefault();
    const name = clean(adding);
    if (!name) return;
    if (taken(name)) return setError("Já existe uma subcategoria com esse nome.");
    actions.setSubcategories(category, [...list, name]);
    setAdding("");
    setError("");
  };

  const rename = () => {
    const to = clean(editing.to);
    if (!to) return setError("Escreva o nome.");
    if (taken(to, editing.from)) return setError("Já existe uma subcategoria com esse nome.");
    actions.setSubcategories(category, list.map((item) => (item === editing.from ? to : item)), { from: editing.from, to });
    setEditing(null);
    setError("");
  };

  return (
    <Modal open title="Editar subcategorias" description="Renomear muda também o que já foi lançado. Apagar só tira da lista: as contas antigas ficam como estão." onClose={onClose}>
      <Field label="Categoria">
        <Select
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            setEditing(null);
            setError("");
          }}
        >
          {names.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
      </Field>
      <ul className="divide-y divide-slate-100">
        {list.map((name) =>
          editing?.from === name ? (
            <li key={name} className="flex items-center gap-1 py-1.5">
              <Input autoFocus aria-label="Nome da subcategoria" value={editing.to} maxLength={40} onChange={(event) => setEditing({ from: name, to: event.target.value })} />
              <IconButton label="Salvar nome" onClick={rename}>
                <Check className="size-4" />
              </IconButton>
              <IconButton label="Cancelar" onClick={() => setEditing(null)}>
                <X className="size-4" />
              </IconButton>
            </li>
          ) : (
            <li key={name} className="flex items-center justify-between gap-2 py-1 text-sm font-semibold text-primary-dark">
              <span className="min-w-0 truncate">{name}</span>
              <span className="flex shrink-0">
                <IconButton label={`Renomear ${name}`} onClick={() => setEditing({ from: name, to: name })}>
                  <Pencil className="size-4" />
                </IconButton>
                <IconButton label={`Apagar ${name}`} onClick={() => actions.setSubcategories(category, list.filter((item) => item !== name))}>
                  <Trash2 className="size-4" />
                </IconButton>
              </span>
            </li>
          ),
        )}
        {list.length === 0 ? <li className="py-3 text-xs text-slate-500">Nenhuma subcategoria. Crie a primeira abaixo.</li> : null}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input aria-label="Nova subcategoria" value={adding} maxLength={40} placeholder="Nova subcategoria" onChange={(event) => setAdding(event.target.value)} />
        <Button type="submit" className="shrink-0" disabled={!adding.trim()}>
          <Plus className="size-4" /> Criar
        </Button>
      </form>
      {error ? <p role="alert" className="text-xs font-semibold text-red-600">{error}</p> : null}
    </Modal>
  );
}
