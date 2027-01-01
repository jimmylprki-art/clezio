/**
 * Estado único do app.
 *
 * Um objeto (`state`) guarda categorias, cartões, boletos, lançamentos e
 * preferências. Toda mutação passa por uma ação daqui — nenhum componente
 * escreve direto no storage — para que persistência, sincronização e alarmes
 * tenham um só ponto de entrada.
 */
import { findDuplicateBill } from "../lib/duplicates.js";
import { DEFAULT_DEBT_CATEGORY, cleanExtra, debtCategoryFor, normalizeCustomCategory, normalizeReceivable } from "../lib/customCategories.js";
import { dueEventSteps, eventAlarms, eventWhen, normalizeEvent } from "../lib/events.js";
import { setUnlocked } from "../lib/lockSession.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { alertsFor, playAlarmTone, showNotification, upcomingAlerts } from "../lib/alarm.js";
import { cancelNativeAlarms, isNativeApp, syncNativeAlarms } from "../lib/nativeAlarms.js";
import { disablePush, syncPushAlarms } from "../lib/pushClient.js";
import {
  applyCardPayment,
  applyPayment,
  billRemaining,
  budgetBuckets,
  monthSnapshot,
  portfolioTotals,
  spendingByCategory,
} from "../lib/finance.js";
import { brl, currentMonthKey, round2, toNumber, uid } from "../lib/format.js";
import {
  backend,
  clearDeviceData,
  hasFirebase,
  loadLocal,
  loadLocalOwner,
  localSeedFor,
  migrateLegacy,
  saveLocal,
  saveRemote,
  watchRemote,
} from "../lib/persistence.js";
import { idToken, signInWithEmail, signOutUser, signUpWithEmail, watchAuth } from "../lib/auth.js";
import { FinanceContext } from "./financeContext.js";
import { useExternalSync } from "./useExternalSync.js";
import { billStatusUpdate } from "../lib/externalInbox.js";
import { queueStatus } from "../lib/externalSync.js";
import Auth from "../components/Auth.jsx";
import { mergePerson, normalizePerson, pruneFutureAutoPayments, ruleChanged, teamPaymentBill, TEAM_CATEGORY } from "../lib/team.js";
import {
  applyRecurring,
  createInitialState,
  hydrate,
  localStamp,
  normalizeBill,
  normalizeCard,
  normalizeExpense,
} from "./initialState.js";


/**
 * Lança um item na categoria: "Eu pago" vira boleto; "Me devem" vira valor a receber.
 * Item repetido (mesma pessoa + valor + vencimento) não entra.
 */
function withCustomItem(prev, category, input) {
  const base = {
    creditor: input.creditor,
    totalAmount: input.totalAmount,
    dueDate: input.dueDate,
    notes: input.notes ?? "",
    category: category.name,
    customCategoryId: category.id,
    extra: cleanExtra(category.fields, input.extra),
    photoId: input.photoId ?? null,
  };
  if (category.direction === "receive") {
    if (findDuplicateBill(prev.receivables, base)) return prev;
    return { ...prev, receivables: [normalizeReceivable({ ...base, id: uid("rec") }), ...prev.receivables] };
  }
  if (findDuplicateBill(prev.bills, base)) return prev;
  return {
    ...prev,
    bills: [normalizeBill({ ...base, subcategory: "", id: uid("bill"), paidAmount: 0, alertsSent: {} }), ...prev.bills],
  };
}

export function FinanceProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(!hasFirebase);
  const [state, setState] = useState(() => {
    if (hasFirebase) return createInitialState({ seeded: false });
    const stored = hydrate(loadLocal()) ?? createInitialState();
    // O app sempre abre no mês corrente: antes, quem abria em janeiro caía
    // no último mês visto (dezembro) e via o saldo errado.
    return { ...stored, settings: { ...stored.settings, activeMonth: currentMonthKey() } };
  });
  const [now, setNow] = useState(() => Date.now());
  // Com a nuvem: true depois do primeiro snapshot do usuário logado.
  const [remoteLoaded, setRemoteLoaded] = useState(false);
  const [sync, setSync] = useState({
    backend,
    status: backend === "firestore" ? "connecting" : "local",
    error: null,
  });

  const skipSave = useRef(false);
  const stateRef = useRef(state);

  /* O ref segue o estado por efeito, nunca durante o render. */
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  /* ---------------------------------------------------------- persistência */

  useEffect(() => {
    if (skipSave.current) {
      skipSave.current = false;
      return undefined;
    }

    // Com a nuvem, nada é gravado antes de carregar a conta: o estado vazio
    // da tela de login não pode apagar os dados guardados no aparelho nem
    // sobrescrever a nuvem com o que ainda não chegou dela.
    if (hasFirebase && !remoteLoaded) return undefined;

    saveLocal(state, hasFirebase ? user?.uid : undefined);

    const timer = setTimeout(() => {
      saveRemote(user?.uid, state)
        .then(() =>
          setSync((current) =>
            current.backend === "firestore" ? { ...current, status: "online", error: null } : current,
          ),
        )
        .catch((error) =>
          setSync((current) => ({
            ...current,
            status: "offline",
            error: String(error?.message ?? error),
          })),
        );
    }, 600);

    return () => clearTimeout(timer);
  }, [state, user, remoteLoaded]);

  useEffect(() => {
    if (backend !== "firestore") return undefined;
    if (!user) return undefined;

    return watchRemote(
      user.uid,
      (remote, _updatedAt) => {
        setRemoteLoaded(true);
        const next = hydrate(remote);
        if (!next) {
          setSync((current) => ({ ...current, status: "online", error: null }));
          // Conta nova na nuvem: leva o que já estava neste aparelho (e o
          // efeito de gravação sobe isso para a conta).
          const local = localSeedFor(user.uid, hydrate(loadLocal()), loadLocalOwner());
          if (local) {
            setState((prev) => ({ ...local, settings: { ...local.settings, activeMonth: prev.settings.activeMonth } }));
          }
          return;
        }
        skipSave.current = true;
        // O mês em tela é de cada dispositivo: a sincronização não pode
        // arrastar quem está olhando outubro para o mês que o celular salvou.
        setState((prev) => ({ ...next, settings: { ...next.settings, activeMonth: prev.settings.activeMonth } }));
        setSync((current) => ({ ...current, status: "online", error: null }));
      },
      (error) => setSync((current) => ({ ...current, status: "offline", error: String(error?.message ?? error) })),
    );
  }, [user]);

  /* ---------------------------------------------------------- autenticação */

  useEffect(() => {
    if (!hasFirebase) return undefined;
    let unsubscribe = () => {};
    let cancelled = false;
    watchAuth(async (nextUser) => {
      if (cancelled) return;
      setUser(nextUser);
      setAuthReady(true);
      setRemoteLoaded(false);
      if (!nextUser) {
        setState(createInitialState({ seeded: false }));
        setSync((current) => ({ ...current, status: "connecting", error: null }));
      } else {
        try {
          await migrateLegacy(nextUser.uid);
        } catch (error) {
          // migração é best-effort; não bloqueia o login
          console.warn("migração legada falhou:", error?.message);
        }
        setSync((current) => ({ ...current, status: "connecting", error: null }));
      }
    }).then((unsub) => {
      // Se o efeito já foi desmontado (StrictMode, troca de tela), o listener
      // chegou tarde: desliga na hora em vez de vazar um segundo observador.
      if (cancelled) unsub();
      else unsubscribe = unsub;
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  /* -------------------------------------- alarmes agendados no celular */

  // App instalado: refaz os avisos do sistema quando boletos/equipe mudam e
  // uma vez por dia. Só depois de carregar a conta (estado vazio apagaria tudo).
  const alarmsReady = !hasFirebase || Boolean(user && remoteLoaded);
  const alarmDay = new Date(now).toDateString();
  useEffect(() => {
    if (!alarmsReady) return undefined;
    const timer = setTimeout(() => {
      const plan = state.settings.alertsEnabled
        ? { bills: state.bills, people: state.people, receivables: state.receivables, events: state.events }
        : { bills: [], people: [] };
      // App instalado: agenda no próprio celular. Navegador: o servidor manda por push.
      (isNativeApp() ? syncNativeAlarms(plan) : syncPushAlarms(plan)).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [alarmsReady, state.bills, state.people, state.receivables, state.events, state.settings.alertsEnabled, alarmDay]);

  /* -------------------------------------------------------------- alarmes */

  const fireDueAlerts = useCallback(() => {
    const current = stateRef.current;
    if (!current.settings.alertsEnabled) return;

    const dueEvents = dueEventSteps(current.events, new Date());
    if (dueEvents.length) {
      playAlarmTone();
      if (!isNativeApp()) {
        const [{ event }] = dueEvents;
        showNotification(`Compromisso: ${event.title}`, `${eventWhen(event)}.`);
      }
      const stamp = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        events: prev.events.map((event) => {
          const entry = dueEvents.find((item) => item.event.id === event.id);
          return entry ? { ...event, alertsSent: { ...event.alertsSent, ...Object.fromEntries(entry.steps.map((step) => [step, stamp])) } } : event;
        }),
      }));
    }

    const due = alertsFor(current.bills, new Date());
    if (!due.length) return;

    playAlarmTone();
    // No app instalado os avisos já estão agendados no sistema (tocam com a
    // tela desligada); aqui seria aviso duplicado.
    if (!isNativeApp()) {
      const [first] = due;
      const amount = brl(billRemaining(first.bill));
      const isTeam = first.bill.category === TEAM_CATEGORY;
      showNotification(
        `${isTeam ? "Pagamento da equipe" : "Boleto"}: ${first.bill.creditor}`,
        `${amount} em aberto — ${first.overdue ? "em atraso" : first.days === 0 ? "vence hoje" : `vence em ${first.days} dias`}.`,
      );
    }

    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((bill) => {
        const entry = due.find((item) => item.bill.id === bill.id);
        if (!entry) return bill;
        const alertsSent = { ...(bill.alertsSent ?? {}) };
        for (const step of entry.steps) alertsSent[step] = new Date().toISOString();
        return { ...bill, alertsSent };
      }),
    }));
  }, []);

  /* Verificação periódica: relógio da escada de alertas + disparo. */
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      // recorrência antes do alarme: o pagamento criado agora já toca neste tick
      setState((prev) => applyRecurring(prev, new Date()));
      setTimeout(fireDueAlerts, 0);
    };
    const interval = setInterval(tick, 30_000);
    const warmup = setTimeout(tick, 900);
    return () => {
      clearInterval(interval);
      clearTimeout(warmup);
    };
  }, [fireDueAlerts]);

  const activeAlerts = useMemo(() => upcomingAlerts(state.bills, new Date(now)), [state.bills, now]);

  /* Lançamentos feitos por outra pessoa no formulário do Worker. */
  const externalReady = !hasFirebase || Boolean(user && remoteLoaded);
  const external = useExternalSync(state, setState, externalReady, hasFirebase ? idToken : null);

  /* --------------------------------------------------------------- ações */

  const setSettings = useCallback((patch) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  }, []);

  const setActiveMonth = useCallback(
    (monthKey) => setSettings({ activeMonth: monthKey }),
    [setSettings],
  );

  const addExpense = useCallback((input) => {
    setState((prev) => {
      const expense = normalizeExpense({
        ...input,
        id: uid("exp"),
        date: input.date ?? localStamp(new Date()),
        cardId: input.cardId ?? null,
      });
      const cards = expense.cardId
        ? prev.cards.map((item) =>
            item.id === expense.cardId
              ? { ...item, used: round2(toNumber(item.used) + toNumber(expense.amount)) }
              : item,
          )
        : prev.cards;
      return { ...prev, cards, expenses: [expense, ...prev.expenses] };
    });
  }, []);

  const removeExpense = useCallback((id) => {
    setState((prev) => {
      const expense = prev.expenses.find((item) => item.id === id);
      if (!expense) return prev;
      const cards = expense.cardId
        ? prev.cards.map((item) =>
            item.id === expense.cardId
              ? { ...item, used: Math.max(0, round2(toNumber(item.used) - toNumber(expense.amount))) }
              : item,
          )
        : prev.cards;
      return { ...prev, cards, expenses: prev.expenses.filter((item) => item.id !== id) };
    });
  }, []);

  /** Boleto em duplicidade (mesmo código ou credor + valor + vencimento) não entra. */
  const addBill = useCallback((input) => {
    setState((prev) => {
      if (findDuplicateBill(prev.bills, input)) return prev;
      return {
        ...prev,
        bills: [normalizeBill({ ...input, id: uid("bill"), paidAmount: 0, alertsSent: {} }), ...prev.bills],
      };
    });
  }, []);

  /** Várias parcelas de uma vez; as que já existem não entram de novo. */
  const addBills = useCallback((inputs) => {
    setState((prev) => {
      const fresh = inputs.filter((input) => !findDuplicateBill(prev.bills, input));
      if (!fresh.length) return prev;
      const added = fresh.map((input) => normalizeBill({ ...input, id: uid("bill"), paidAmount: 0, alertsSent: {} }));
      return { ...prev, bills: [...added, ...prev.bills] };
    });
  }, []);

  /** Compromisso novo ou editado (com id). Data ou hora nova volta a avisar. */
  const saveEvent = useCallback((input) => {
    setState((prev) => {
      const event = normalizeEvent({ ...input, alertsSent: {} });
      // Aviso cujo horário já passou não toca assim que a pessoa salva.
      const now = new Date();
      for (const { step, at } of eventAlarms(event)) if (at <= now) event.alertsSent[step] = now.toISOString();
      const exists = prev.events.some((item) => item.id === event.id);
      return { ...prev, events: exists ? prev.events.map((item) => (item.id === event.id ? event : item)) : [...prev.events, event] };
    });
  }, []);

  const removeEvent = useCallback((id) => {
    setState((prev) => ({ ...prev, events: prev.events.filter((event) => event.id !== id) }));
  }, []);

  /** Subcategorias de uma categoria. `renamed` leva o que já foi lançado para o nome novo. */
  const setSubcategories = useCallback((category, list, renamed = null) => {
    setState((prev) => {
      if (!prev.categories[category]) return prev;
      const swap = (item) =>
        renamed && item.category === category && item.subcategory === renamed.from ? { ...item, subcategory: renamed.to } : item;
      return {
        ...prev,
        categories: { ...prev.categories, [category]: list },
        bills: renamed ? prev.bills.map(swap) : prev.bills,
        expenses: renamed ? prev.expenses.map(swap) : prev.expenses,
      };
    });
  }, []);

  /**
   * Baixa (parcial ou total). O alarme não é desligado aqui: ele depende do
   * saldo, e `billStatus`/`alertsFor` recalculam a partir de `paidAmount`.
   */
  const payBill = useCallback((id, amount, extra = {}) => {
    const value = Math.abs(toNumber(amount));
    if (!value) return;

    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((bill) => (bill.id === id ? applyPayment(bill, value, new Date(), extra) : bill)),
    }));
  }, []);

  /** Edita campos simples do boleto (hoje: código de barras). */
  const updateBill = useCallback((id, patch) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((bill) => (bill.id === id ? normalizeBill({ ...bill, ...patch }) : bill)),
    }));
  }, []);

  const reopenBill = useCallback((id) => {
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((bill) =>
        bill.id === id ? { ...bill, paidAmount: 0, alertsSent: {}, payments: [], invoicePendingSince: null } : bill,
      ),
    }));
  }, []);

  const removeBill = useCallback((id) => {
    // Pagamento que veio do link: o formulário passa a mostrar "Cancelado".
    const removed = stateRef.current.bills.find((bill) => bill.id === id);
    const cancelled = billStatusUpdate(removed, { cancelled: true });
    if (cancelled) queueStatus([cancelled]);
    setState((prev) => ({ ...prev, bills: prev.bills.filter((bill) => bill.id !== id) }));
  }, []);

  /* ------------------------------------------- categorias personalizadas */

  /** Cria a categoria; "Eu pago" também vira categoria dos boletos. Devolve o id. */
  const addCustomCategory = useCallback((input) => {
    const category = normalizeCustomCategory(input);
    setState((prev) => ({
      ...prev,
      customCategories: [...prev.customCategories, category],
      categories:
        category.direction === "pay" && !prev.categories[category.name]
          ? { ...prev.categories, [category.name]: [] }
          : prev.categories,
    }));
    return category.id;
  }, []);

  /** Edita nome e campos (o tipo não muda: os itens já lançados dependem dele). */
  const updateCustomCategory = useCallback((id, patch) => {
    setState((prev) => {
      const current = prev.customCategories.find((cat) => cat.id === id);
      if (!current) return prev;
      const next = normalizeCustomCategory({ ...current, ...patch, id, direction: current.direction });
      const renamed = next.name !== current.name;
      let categories = prev.categories;
      if (current.direction === "pay" && renamed) {
        const { [current.name]: subs = [], ...rest } = prev.categories;
        categories = { ...rest, [next.name]: subs };
      }
      return {
        ...prev,
        categories,
        customCategories: prev.customCategories.map((cat) => (cat.id === id ? next : cat)),
        bills: renamed
          ? prev.bills.map((bill) => (bill.customCategoryId === id ? { ...bill, category: next.name } : bill))
          : prev.bills,
        receivables: renamed
          ? prev.receivables.map((item) => (item.customCategoryId === id ? { ...item, category: next.name } : item))
          : prev.receivables,
      };
    });
  }, []);

  /** Apaga a categoria e os itens lançados nela. */
  const removeCustomCategory = useCallback((id) => {
    setState((prev) => {
      const current = prev.customCategories.find((cat) => cat.id === id);
      if (!current) return prev;
      const { [current.name]: _removed, ...rest } = prev.categories;
      return {
        ...prev,
        customCategories: prev.customCategories.filter((cat) => cat.id !== id),
        categories: current.direction === "pay" ? rest : prev.categories,
        bills: prev.bills.filter((bill) => bill.customCategoryId !== id),
        receivables: prev.receivables.filter((item) => item.customCategoryId !== id),
      };
    });
  }, []);

  /**
   * Lança um item na categoria: "Eu pago" vira boleto; "Me devem" vira valor a receber.
   * Item repetido (mesma pessoa + valor + vencimento) não entra.
   */
  const addCustomItem = useCallback((categoryId, input) => {
    setState((prev) => {
      const category = prev.customCategories.find((cat) => cat.id === categoryId);
      return category ? withCustomItem(prev, category, input) : prev;
    });
  }, []);

  /**
   * Dívida dita ao Secretário ("o James me deve 50"): lança na categoria
   * escolhida ou na do tipo ("Me devem" / "Eu devo"), criando-a se faltar.
   */
  const addDebt = useCallback((direction, input, categoryId = null) => {
    setState((prev) => {
      let next = prev;
      let category =
        (categoryId && prev.customCategories.find((cat) => cat.id === categoryId && cat.direction === direction)) ||
        debtCategoryFor(prev.customCategories, direction, input.creditor);
      if (!category) {
        category = normalizeCustomCategory({ name: DEFAULT_DEBT_CATEGORY[direction], direction });
        next = {
          ...prev,
          customCategories: [...prev.customCategories, category],
          categories:
            direction === "pay" && !prev.categories[category.name] ? { ...prev.categories, [category.name]: [] } : prev.categories,
        };
      }
      return withCustomItem(next, category, input);
    });
  }, []);

  /** Recebimento (parcial ou total) de um valor a receber, com o comprovante. */
  const receivePayment = useCallback((id, amount, extra = {}) => {
    const value = Math.abs(toNumber(amount));
    if (!value) return;
    setState((prev) => ({
      ...prev,
      receivables: prev.receivables.map((item) => (item.id === id ? applyPayment(item, value, new Date(), extra) : item)),
    }));
  }, []);

  const removeReceivable = useCallback((id) => {
    setState((prev) => ({ ...prev, receivables: prev.receivables.filter((item) => item.id !== id) }));
  }, []);

  /* ---------------------------------------------------------------- equipe */

  /** Chave Pix enviada pelo link para alguém já cadastrado: o dono aceita (troca) ou recusa. */
  const resolveKeyChange = useCallback((id, accept) => {
    setState((prev) => {
      const change = (prev.keyChanges ?? []).find((item) => item.id === id);
      if (!change) return prev;
      const keyChanges = prev.keyChanges.filter((item) => item.id !== id);
      if (!accept) return { ...prev, keyChanges };
      return {
        ...prev,
        keyChanges,
        people: prev.people.map((person) =>
          person.id === change.personId ? normalizePerson({ ...person, pixKey: change.pixKey, pixKeyType: change.pixKeyType }) : person,
        ),
      };
    });
  }, []);

  const addPerson = useCallback((input) => {
    const person = normalizePerson({ ...input, id: uid("person") });
    setState((prev) => applyRecurring({ ...prev, people: [...prev.people, person] }, new Date()));
    return person.id;
  }, []);

  const updatePerson = useCallback((id, patch) => {
    setState((prev) => {
      const now = new Date();
      const before = prev.people.find((person) => person.id === id);
      const people = prev.people.map((person) => (person.id === id ? mergePerson(person, patch, now) : person));
      const renamed = people.find((person) => person.id === id);
      // Regra mudou ou recorrência pausada: tira os automáticos futuros ainda
      // não pagos, para não tocar alarme do dia antigo nem duplicar o período.
      const stopped = before && renamed && (!renamed.recurring || !renamed.active);
      const prevBills =
        before && renamed && (stopped || ruleChanged(before, renamed))
          ? pruneFutureAutoPayments(prev.bills, id, now)
          : prev.bills;
      // Nome novo vale para os pagamentos ainda em aberto; os quitados guardam o nome da época.
      const bills = prevBills.map((bill) =>
        bill.payeeId === id && renamed && toNumber(bill.paidAmount) < toNumber(bill.totalAmount)
          ? { ...bill, creditor: renamed.name }
          : bill,
      );
      return applyRecurring({ ...prev, people, bills }, new Date());
    });
  }, []);

  /** Remove o cadastro; os pagamentos (e o histórico) continuam nos boletos. */
  const removePerson = useCallback((id) => {
    setState((prev) => ({ ...prev, people: prev.people.filter((person) => person.id !== id) }));
  }, []);

  const addTeamPayment = useCallback((personId, input) => {
    setState((prev) => {
      const person = prev.people.find((item) => item.id === personId);
      if (!person) return prev;
      const bill = normalizeBill({ ...teamPaymentBill(person, input), id: uid("bill"), paidAmount: 0, alertsSent: {} });
      if (!(bill.totalAmount > 0)) return prev;
      return { ...prev, bills: [bill, ...prev.bills] };
    });
  }, []);

  const addCard = useCallback((input) => {
    setState((prev) => ({ ...prev, cards: [...prev.cards, normalizeCard({ ...input, id: uid("card") })] }));
  }, []);

  const updateCard = useCallback((id, patch) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((card) => (card.id === id ? normalizeCard({ ...card, ...patch, id }) : card)),
    }));
  }, []);

  /** Pagamento da fatura (parcial ou total): devolve o limite e guarda o comprovante. */
  const payCard = useCallback((id, amount, extra = {}) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((card) => (card.id === id ? applyCardPayment(card, amount, new Date(), extra) : card)),
    }));
  }, []);

  const removeCard = useCallback((id) => {
    setState((prev) => ({ ...prev, cards: prev.cards.filter((card) => card.id !== id) }));
  }, []);

  const setBudget = useCallback((category, value) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        budgets: { ...prev.settings.budgets, [category]: round2(Math.max(0, toNumber(value))) },
      },
    }));
  }, []);

  /** Com conta na nuvem, "reiniciar" zera a conta; dados de exemplo só no modo sem conta. */
  const resetDemo = useCallback(() => {
    setState((prev) => ({
      ...createInitialState({ seeded: !hasFirebase }),
      settings: { ...createInitialState({ seeded: false }).settings, activeMonth: prev.settings.activeMonth },
    }));
  }, []);

  const togglePrivacy = useCallback(() => {
    setSettings({ privacyMode: !stateRef.current.settings.privacyMode });
  }, [setSettings]);

  /* ------------------------------------------------------------ derivados */

  const activeMonth = state.settings.activeMonth;
  const snapshot = useMemo(() => monthSnapshot(state, activeMonth), [state, activeMonth]);
  const buckets = useMemo(() => budgetBuckets(snapshot, state.settings.income), [snapshot, state.settings.income]);
  const categories = useMemo(() => spendingByCategory(snapshot), [snapshot]);
  const totals = useMemo(() => portfolioTotals(state), [state]);

  const signIn = useCallback(async (email, password) => {
    const u = await signInWithEmail(email, password);
    setUnlocked(true);
    setUser(u);
    return u;
  }, []);

  const signUp = useCallback(async (email, password) => {
    const u = await signUpWithEmail(email, password);
    setUser(u);
    return u;
  }, []);

  const signOut = useCallback(async () => {
    await cancelNativeAlarms();
    await disablePush();
    await signOutUser();
    // Nada da conta fica no aparelho, e a página recomeça do zero (a chave do
    // link e a sincronização ficam em memória até recarregar).
    clearDeviceData();
    setUnlocked(false);
    window.location.reload();
  }, []);

  const actions = useMemo(
    () => ({
      addExpense,
      removeExpense,
      addBill,
      addBills,
      saveEvent,
      removeEvent,
      setSubcategories,
      updateBill,
      payBill,
      reopenBill,
      removeBill,
      addCard,
      updateCard,
      payCard,
      removeCard,
      setSettings,
      setBudget,
      setActiveMonth,
      togglePrivacy,
      resetDemo,
      signIn,
      signUp,
      signOut,
      addPerson,
      updatePerson,
      removePerson,
      addTeamPayment,
      addCustomCategory,
      updateCustomCategory,
      removeCustomCategory,
      addCustomItem,
      addDebt,
      resolveKeyChange,
      receivePayment,
      removeReceivable,
    }),
    [
      addCustomCategory,
      updateCustomCategory,
      removeCustomCategory,
      addCustomItem,
      addDebt,
      resolveKeyChange,
      receivePayment,
      removeReceivable,
      addPerson,
      updatePerson,
      removePerson,
      addTeamPayment,
      addExpense,
      removeExpense,
      addBill,
      addBills,
      saveEvent,
      removeEvent,
      setSubcategories,
      updateBill,
      payBill,
      reopenBill,
      removeBill,
      addCard,
      updateCard,
      payCard,
      removeCard,
      setSettings,
      setBudget,
      setActiveMonth,
      togglePrivacy,
      resetDemo,
      signIn,
      signUp,
      signOut,
    ],
  );

  const value = useMemo(
    () => ({
      state,
      settings: state.settings,
      cards: state.cards,
      bills: state.bills,
      expenses: state.expenses,
      people: state.people,
      customCategories: state.customCategories,
      receivables: state.receivables,
      events: state.events,
      categoryTree: state.categories,
      activeMonth,
      snapshot,
      buckets,
      categories,
      totals,
      alerts: activeAlerts,
      sync,
      user,
      actions,
      external,
    }),
    [state, activeMonth, snapshot, buckets, categories, totals, activeAlerts, sync, user, actions, external],
  );

  if (hasFirebase && !authReady) {
    return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Carregando sessão…</div>;
  }
  if (hasFirebase && !user) {
    return <Auth onSignIn={actions.signIn} onSignUp={actions.signUp} />;
  }

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}
