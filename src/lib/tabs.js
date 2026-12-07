import { CalendarDays, MessageCircle, Receipt, Users } from "lucide-react";

/** Abas da barra de baixo — espelham navigationTabs do manifesto. */
export const TABS = [
  { id: "dashboard", label: "Início", shortLabel: "Início", icon: CalendarDays },
  { id: "assistant", label: "Secretário IA", shortLabel: "Secretário", icon: MessageCircle },
  { id: "accounts", label: "Contas", shortLabel: "Contas", icon: Receipt },
  { id: "team", label: "Equipe & Fornecedores", shortLabel: "Equipe", icon: Users },
];

/** Dentro de Contas: boletos, cartões e categorias. */
export const ACCOUNT_SECTIONS = [
  { id: "bills", label: "Boletos" },
  { id: "cards", label: "Cartões" },
  { id: "categories", label: "Categorias" },
];

export const isAccountSection = (id) => ACCOUNT_SECTIONS.some((section) => section.id === id);

/** Abas que filtram por mês (mostram o seletor no cabeçalho). */
export const MONTH_TABS = new Set(["accounts"]);

export const tabById = (id) => TABS.find((tab) => tab.id === id) ?? TABS[0];
