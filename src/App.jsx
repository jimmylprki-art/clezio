import { useCallback, useState } from "react";
import AppShell from "./components/AppShell.jsx";
import Assistant from "./components/Assistant.jsx";
import Bills from "./components/Bills.jsx";
import Cards from "./components/Cards.jsx";
import Categories from "./components/Categories.jsx";
import Dashboard from "./components/Dashboard.jsx";
import Team from "./components/Team.jsx";
import { uid } from "./lib/format.js";

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [options, setOptions] = useState({});
  const [pendingAsk, setPendingAsk] = useState(null);

  const navigate = useCallback((nextTab, nextOptions = {}) => {
    setTab(nextTab);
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
      {tab === "bills" ? <Bills openNew={Boolean(options.openNew)} /> : null}
      {tab === "cards" ? <Cards /> : null}
      {tab === "team" ? <Team /> : null}
      {tab === "categories" ? <Categories /> : null}
    </AppShell>
  );
}
