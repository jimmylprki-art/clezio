import { ChevronLeft, ChevronRight, CloudOff, Cloud, Eye, EyeOff, Menu, Settings } from "lucide-react";
import { addMonthsToKey, currentMonthKey, monthLabel } from "../lib/format.js";
import { cx } from "../lib/cx.js";
import { MONTH_TABS, TABS } from "../lib/tabs.js";
import { useFinance } from "../state/financeContext.js";
import { IconButton } from "./ui/primitives.jsx";

function MonthSwitcher() {
  const { activeMonth, actions } = useFinance();
  const isCurrent = activeMonth === currentMonthKey();

  return (
    <div className="mx-auto flex w-full items-center justify-between rounded-2xl bg-white p-1 sm:max-w-xs ring-1 ring-primary/10">
      <IconButton
        label="Mês anterior"
        className="size-8"
        onClick={() => actions.setActiveMonth(addMonthsToKey(activeMonth, -1))}
      >
        <ChevronLeft className="size-4" />
      </IconButton>
      <button
        type="button"
        onClick={() => actions.setActiveMonth(currentMonthKey())}
        className={cx(
          "h-8 flex-1 px-1 text-center text-sm font-semibold first-letter:uppercase",
          isCurrent ? "text-primary" : "text-slate-500 hover:text-primary",
        )}
        title={isCurrent ? "Mês atual" : "Voltar para o mês atual"}
      >
        {monthLabel(activeMonth)}
      </button>
      <IconButton
        label="Próximo mês"
        className="size-8"
        onClick={() => actions.setActiveMonth(addMonthsToKey(activeMonth, 1))}
      >
        <ChevronRight className="size-4" />
      </IconButton>
    </div>
  );
}

function SyncBadge() {
  const { sync } = useFinance();
  if (sync.backend === "local") {
    return (
      <span
        title="Persistência local neste navegador. Configure o Firebase para sincronizar entre dispositivos."
        className="hidden items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-500 sm:inline-flex"
      >
        <CloudOff className="size-3" /> local
      </span>
    );
  }
  return (
    <span
      title={sync.error ?? "Sincronizado com o Firestore em tempo real."}
      className={cx(
        "hidden items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold sm:inline-flex",
        sync.status === "online" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700",
      )}
    >
      <Cloud className="size-3" /> {sync.status === "online" ? "nuvem" : sync.status}
    </span>
  );
}

export default function AppShell({ tab, onTabChange, onMenu, onPreferences, children }) {
  const { settings, actions, alerts } = useFinance();
  const tabs = TABS.filter((item) => !(settings.hiddenParts ?? []).includes(item.id));
  const showMonth = MONTH_TABS.has(tab);

  return (
    <div className={cx("min-h-dvh bg-surface", settings.privacyMode && "privacy-on", settings.bigText && "big-text")}>
      <header className="sticky top-0 z-30 border-b border-primary/5 bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-2.5 sm:gap-3 sm:py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <IconButton label="Abrir menu" onClick={onMenu} className="shrink-0 bg-primary text-white shadow-sm hover:bg-primary-bright hover:text-white">
                <Menu className="size-5" />
              </IconButton>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-base font-extrabold tracking-tight text-primary-dark">{settings.appName || "Clézio"}</p>
                <p className="truncate text-xs font-medium text-slate-500 first-letter:uppercase">
                  {new Date().toLocaleDateString("pt-BR", settings.bigText ? { day: "numeric", month: "short" } : { weekday: "short", day: "numeric", month: "long" })}
                </p>
              </div>
              <SyncBadge />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {alerts.length > 0 ? (
                <span
                  title={`${alerts.length} conta(s) vencendo ou em atraso`}
                  className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-1 text-xs font-bold text-red-700"
                >
                  <BellDot /> {alerts.length}
                </span>
              ) : null}
              <IconButton
                label={settings.privacyMode ? "Mostrar valores" : "Ocultar valores"}
                onClick={actions.togglePrivacy}
                className={settings.privacyMode ? "bg-primary/10 text-primary" : undefined}
              >
                {settings.privacyMode ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </IconButton>
              <IconButton label="Preferências" onClick={onPreferences}>
                <Settings className="size-5" />
              </IconButton>
            </div>
          </div>

          {showMonth ? <MonthSwitcher /> : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pt-4 pb-32">{children}</main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-primary/5 bg-white/95 pt-2 backdrop-blur-md">
        <div
          className="mx-auto grid w-full max-w-xl px-2"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map(({ id, shortLabel, icon: Icon }) => {
            const active = id === tab;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex min-w-0 flex-col items-center gap-1 rounded-2xl px-0.5 py-1.5 text-xs font-semibold transition",
                  active ? "text-primary" : "text-slate-500 hover:text-primary/70",
                )}
              >
                <span
                  className={cx(
                    "grid h-11 w-14 place-items-center rounded-2xl transition",
                    active ? "glow-tab bg-primary text-white" : "bg-transparent",
                  )}
                >
                  <Icon className="size-6" aria-hidden />
                </span>
                <span className="w-full truncate text-center">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

    </div>
  );
}

function BellDot() {
  return <span className="size-1.5 rounded-full bg-red-500" aria-hidden />;
}
