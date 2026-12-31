import { useCallback, useEffect, useState } from "react";
import AppShell from "./components/AppShell.jsx";
import Assistant from "./components/Assistant.jsx";
import Bills from "./components/Bills.jsx";
import Cards from "./components/Cards.jsx";
import ReceiptsArchive from "./components/ReceiptsArchive.jsx";
import Categories from "./components/Categories.jsx";
import CustomCategories from "./components/CustomCategories.jsx";
import EventModal from "./components/EventModal.jsx";
import Help from "./components/Help.jsx";
import LockGate from "./components/LockGate.jsx";
import SideMenu from "./components/SideMenu.jsx";
import Preferences from "./components/Preferences.jsx";
import { useFinance } from "./state/financeContext.js";
import Dashboard from "./components/Dashboard.jsx";
import Team from "./components/Team.jsx";
import { Segmented } from "./components/ui/primitives.jsx";
import { uid } from "./lib/format.js";
import { ACCOUNT_SECTIONS, PART_OF, isAccountSection } from "./lib/tabs.js";

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [section, setSection] = useState("bills");
  const [options, setOptions] = useState({});
  const [pendingAsk, setPendingAsk] = useState(null);
  const [dialog, setDialog] = useState(null); // "menu" | "event" | "help" | "prefs"
  // Pedir de novo a mesma tela com outra opção (menu → Novo boleto) remonta a tela.
  const [visit, setVisit] = useState(0);
  const { settings } = useFinance();
  const hiddenParts = settings.hiddenParts ?? [];
  const sections = ACCOUNT_SECTIONS.filter((item) => !hiddenParts.includes(item.id) && !hiddenParts.includes(PART_OF[item.id]));
  const shownSection = sections.some((item) => item.id === section) ? section : "bills";
  const close = useCallback(() => setDialog(null), []);

  useEffect(() => {
    document.title = settings.appName || "Clézio";
  }, [settings.appName]);

  /** Aceita também "bills" / "cards" / "categories": abrem dentro de Contas. */
  const navigate = useCallback((nextTab, nextOptions = {}) => {
    if (isAccountSection(nextTab)) {
      setSection(nextTab);
      setTab("accounts");
    } else {
      setTab(nextTab);
    }
    setOptions(nextOptions);
    setVisit((count) => count + 1);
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
    <LockGate>
    <AppShell tab={tab} onTabChange={changeTab} onMenu={() => setDialog("menu")} onPreferences={() => setDialog("prefs")}>
      {tab === "dashboard" ? <Dashboard onAsk={ask} onNavigate={navigate} /> : null}
      {tab === "assistant" ? (
        <Assistant
          key={visit}
          pendingAsk={pendingAsk}
          onPendingConsumed={() => setPendingAsk(null)}
          autoCamera={Boolean(options.openCamera)}
        />
      ) : null}
      {tab === "accounts" ? (
        <div className="space-y-4">
          {sections.length > 1 ? <Segmented wrap options={sections} value={shownSection} onChange={setSection} /> : null}
          {shownSection === "bills" ? <Bills key={visit} openNew={Boolean(options.openNew)} focusSearch={Boolean(options.focusSearch)} /> : null}
          {shownSection === "cards" ? <Cards /> : null}
          {shownSection === "categories" ? <Categories onOpenSection={setSection} /> : null}
          {shownSection === "pay" || shownSection === "receive" ? <CustomCategories key={shownSection} direction={shownSection} /> : null}
          {shownSection === "receipts" ? <ReceiptsArchive /> : null}
        </div>
      ) : null}
      {tab === "team" ? <Team /> : null}
      {dialog === "menu" ? (
        <SideMenu
          onClose={close}
          onNavigate={navigate}
          onEvent={() => setDialog("event")}
          onHelp={() => setDialog("help")}
          onPreferences={() => setDialog("prefs")}
        />
      ) : null}
      {dialog === "event" ? <EventModal onClose={close} /> : null}
      {dialog === "help" ? <Help onClose={close} /> : null}
      {dialog === "prefs" ? <Preferences open onClose={close} /> : null}
    </AppShell>
    </LockGate>
  );
}
