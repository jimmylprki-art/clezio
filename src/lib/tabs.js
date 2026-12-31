import { CalendarDays, MessageCircle, Receipt, Users } from "lucide-react";

/** Abas da barra de baixo — espelham navigationTabs do manifesto. */
export const TABS = [
  { id: "dashboard", label: "Início", shortLabel: "Início", icon: CalendarDays },
  { id: "assistant", label: "Secretário IA", shortLabel: "Secretário", icon: MessageCircle },
  { id: "accounts", label: "Financeiro", shortLabel: "Financeiro", icon: Receipt },
  { id: "team", label: "Pix", shortLabel: "Pix", icon: Users },
];

/** Dentro de Contas: boletos, cartões e categorias. */
export const ACCOUNT_SECTIONS = [
  { id: "bills", label: "Boletos" },
  { id: "cards", label: "Cartões" },
  { id: "categories", label: "Contas" },
  // Categorias criadas pela pessoa, separadas pelo tipo (antes ficavam todas dentro de Contas).
  { id: "pay", label: "Eu pago" },
  { id: "receive", label: "Me devem" },
  { id: "receipts", label: "Comprovantes" },
];

/** Abas que somem junto quando a pessoa esconde "Contas (categorias)". */
export const PART_OF = { pay: "categories", receive: "categories" };

export const isAccountSection = (id) => ACCOUNT_SECTIONS.some((section) => section.id === id);

/** Abas que filtram por mês (mostram o seletor no cabeçalho). */
export const MONTH_TABS = new Set(["accounts"]);

export const tabById = (id) => TABS.find((tab) => tab.id === id) ?? TABS[0];

/** Partes que a pessoa pode esconder se não usa. Início, Secretário e Boletos ficam sempre. */
export const HIDEABLE_PARTS = [
  { id: "cards", label: "Cartões" },
  { id: "categories", label: "Contas (categorias)" },
  { id: "team", label: "Pix e equipe" },
];
export const normalizeHiddenParts = (value) =>
  Array.isArray(value) ? HIDEABLE_PARTS.map((part) => part.id).filter((id) => value.includes(id)) : [];
