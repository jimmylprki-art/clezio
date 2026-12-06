import { CreditCard, LayoutDashboard, Receipt, Sparkles, Tags, Users } from "lucide-react";

/** Abas fixas do app — espelham navigationTabs do manifesto. */
export const TABS = [
  { id: "dashboard", label: "Visão Geral", shortLabel: "Início", icon: LayoutDashboard },
  { id: "assistant", label: "Secretário IA", shortLabel: "Secretário", icon: Sparkles },
  { id: "bills", label: "Boletos & Baixas", shortLabel: "Boletos", icon: Receipt },
  { id: "cards", label: "Melhor Cartão", shortLabel: "Cartões", icon: CreditCard },
  { id: "team", label: "Equipe & Fornecedores", shortLabel: "Equipe", icon: Users },
  { id: "categories", label: "Categorias", shortLabel: "Categorias", icon: Tags },
];

/** Abas que filtram por mês (mostram o seletor no cabeçalho). */
export const MONTH_TABS = new Set(["dashboard", "bills", "categories"]);

export const tabById = (id) => TABS.find((tab) => tab.id === id) ?? TABS[0];
