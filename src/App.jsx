import { useCallback, useState } from "react";
import AppShell from "./components/AppShell.jsx";
import Assistant from "./components/Assistant.jsx";
import Bills from "./components/Bills.jsx";
import Cards from "./components/Cards.jsx";
import Categories from "./components/Categories.jsx";
import Dashboard from "./components/Dashboard.jsx";
import Team from "./components/Team.jsx";
import { Segmented } from "./components/ui/primitives.jsx";
import { uid } from "./lib/format.js";
import { ACCOUNT_SECTIONS, isAccountSection } from "./lib/tabs.js";

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [section, setSection] = useState("bills");
  const [options, setOptions] = useState({});
  const [pendingAsk, setPendingAsk] = useState(null);

  /** Aceita também "bills" / "cards" / "categories": abrem dentro de Contas. */
  const navigate = useCallback((nextTab, nextOptions = {}) => {
    if (isAccountSection(nextTab)) {
      setSection(nextTab);
      setTab("accounts");
    } else {
      setTab(nextTab);
    }
    setOptions(nextOptions);
  }, []);

  const changeTab = useCallback((nextTab) => {
    setTab(nextTab);
    setOptions({});
  }, []);

  /** Envia a pergunta do painel para o Secretário sem duplicar a tela. */
  const ask = useCallback((prompt) => {
    setPendingAsk({ id: uid("ask"), text: prompt.prompt, promptId: prompt.id });
    setTab("assistant");
    setOptions({});
  }, []);

  return (
    <AppShell tab={tab} onTabChange={changeTab}>
      {tab === "dashboard" ? <Dashboard onAsk={ask} onNavigate={navigate} /> : null}
      {tab === "assistant" ? (
        <Assistant
          pendingAsk={pendingAsk}
          onPendingConsumed={() => setPendingAsk(null)}
          autoCamera={Boolean(options.openCamera)}
        />
      ) : null}
      {tab === "accounts" ? (
        <div className="space-y-4">
          <Segmented options={ACCOUNT_SECTIONS} value={section} onChange={setSection} />
          {section === "bills" ? <Bills openNew={Boolean(options.openNew)} /> : null}
          {section === "cards" ? <Cards /> : null}
          {section === "categories" ? <Categories /> : null}
        </div>
      ) : null}
      {tab === "team" ? <Team /> : null}
    </AppShell>
  );
}
