/**
 * Alarmes agendados no sistema do celular (app instalado): tocam com a tela
 * desligada e o app fechado. Aqui só o plano — quais avisos, quando e com que
 * texto —; quem agenda é nativeAlarms.js.
 *
 * Regras:
 * - Boleto em aberto: 10, 7 e 1 dia antes e no dia, às 08:30.
 * - Vencido: todo dia às 08:30 até a baixa (dentro do horizonte).
 * - Pagamento recorrente da Equipe ainda não lançado: no dia, às 08:30.
 * O plano é refeito a cada mudança, então o horizonte "anda" sozinho.
 */
import { ALERT_STEPS, billRemaining, isBillSettled } from "./finance.js";
import { brl, parseDay, toISODay } from "./format.js";
import { TEAM_CATEGORY, matchesRule } from "./team.js";

export const ALARM_HOUR = 8;
export const ALARM_MINUTE = 30;
export const HORIZON_DAYS = 21;
/** iOS guarda no máximo 64 avisos agendados por app: fica uma folga. */
export const MAX_ALARMS = 60;

const at = (iso) => {
  const date = parseDay(iso);
  date.setHours(ALARM_HOUR, ALARM_MINUTE, 0, 0);
  return date;
};

const addDays = (iso, days) => {
  const date = parseDay(iso);
  date.setDate(date.getDate() + days);
  return toISODay(date);
};

/** Id estável (inteiro 32 bits positivo) para o mesmo aviso sempre ter o mesmo número. */
export function alarmId(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 1) || 1;
}

function billText(bill, dayIso, dueIso) {
  const label = bill.category === TEAM_CATEGORY || bill.payeeId ? "Pagamento da equipe" : "Boleto";
  const diff = Math.round((parseDay(dueIso) - parseDay(dayIso)) / 86_400_000);
  const when = diff < 0 ? "em atraso" : diff === 0 ? "vence hoje" : diff === 1 ? "vence amanhã" : `vence em ${diff} dias`;
  return {
    title: `${label}: ${bill.creditor}`,
    body: `${brl(billRemaining(bill))} em aberto — ${when}.`,
  };
}

/**
 * @returns Array<{ id, at: Date, title, body, billId? }> em ordem de horário,
 *   só no futuro, até MAX_ALARMS.
 */
export function plannedAlarms({ bills = [], people = [] }, now = new Date()) {
  const todayIso = toISODay(now);
  const lastIso = addDays(todayIso, HORIZON_DAYS);
  const plan = [];

  // Vencidos: um aviso por dia somando todos, para não lotar a fila do celular.
  const overdueByDay = new Map();
  for (const bill of bills) {
    if (isBillSettled(bill) || !(billRemaining(bill) > 0) || !bill.dueDate) continue;
    for (const step of ALERT_STEPS) {
      const iso = addDays(bill.dueDate, -step);
      if (iso < todayIso || iso > lastIso) continue;
      plan.push({ id: alarmId(`bill:${bill.id}:${iso}`), at: at(iso), billId: bill.id, ...billText(bill, iso, bill.dueDate) });
    }
    for (let iso = addDays(bill.dueDate, 1); iso <= lastIso; iso = addDays(iso, 1)) {
      if (iso < todayIso) continue;
      const list = overdueByDay.get(iso) ?? [];
      list.push(bill);
      overdueByDay.set(iso, list);
    }
  }
  for (const [iso, list] of overdueByDay) {
    const total = list.reduce((sum, bill) => sum + billRemaining(bill), 0);
    plan.push({
      id: alarmId(`overdue:${iso}`),
      at: at(iso),
      title: list.length === 1 ? `Em atraso: ${list[0].creditor}` : `${list.length} contas em atraso`,
      body: `${brl(total)} em aberto. Dê baixa no Clézio quando pagar.`,
      ...(list.length === 1 ? { billId: list[0].id } : {}),
    });
  }

  // Recorrentes da Equipe que ainda não viraram pagamento lançado.
  const launched = new Set(bills.filter((bill) => bill.payeeId).map((bill) => `${bill.payeeId}:${bill.dueDate}`));
  for (const person of people) {
    if (!person.active || !person.recurring || !(person.agreedAmount > 0)) continue;
    for (let iso = todayIso; iso <= lastIso; iso = addDays(iso, 1)) {
      if (!matchesRule(person, parseDay(iso)) || launched.has(`${person.id}:${iso}`)) continue;
      plan.push({
        id: alarmId(`person:${person.id}:${iso}`),
        at: at(iso),
        title: `Pagamento da equipe: ${person.name}`,
        body: `${brl(person.agreedAmount)} para pagar hoje.`,
      });
    }
  }

  return plan
    .filter((alarm) => alarm.at > now)
    .sort((a, b) => a.at - b.at || a.id - b.id)
    .slice(0, MAX_ALARMS);
}
