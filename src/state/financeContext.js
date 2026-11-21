import { createContext, useContext } from "react";

/** Contexto + hook separados do provider para preservar o Fast Refresh. */
export const FinanceContext = createContext(null);

export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) throw new Error("useFinance precisa estar dentro de <FinanceProvider>.");
  return context;
}
