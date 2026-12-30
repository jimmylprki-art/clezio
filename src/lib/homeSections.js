/** Partes da tela inicial que o usuário pode mostrar ou esconder. O resumo do topo fica sempre. */
export const HOME_SECTIONS = [
  { id: "brief", label: "Recado do Secretário" },
  { id: "ring", label: "Falta pagar no mês (vencido, a vencer, pago)" },
  { id: "agenda", label: "Agenda (contas e compromissos)" },
  { id: "quick", label: "Atalhos (novo boleto, falar gasto, foto)" },
  { id: "thermometer", label: "Termômetro 50/30/20" },
  { id: "canBuy", label: "Posso comprar?" },
  { id: "cards", label: "Cartões" },
  { id: "import", label: "Importar extrato / fatura" },
  { id: "recent", label: "Últimos lançamentos" },
  { id: "ask", label: "Pergunte ao Secretário" },
];

const KNOWN = new Set(HOME_SECTIONS.map((section) => section.id));

/** Lista de ocultos limpa: só ids conhecidos, sem repetição. */
export function normalizeHomeHidden(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => KNOWN.has(id)))];
}

/** Liga/desliga uma parte e devolve a nova lista de ocultos. */
export function toggleHomeSection(hidden, id) {
  const list = normalizeHomeHidden(hidden);
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}
