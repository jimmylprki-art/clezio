/**
 * Alarmes agendados no sistema do celular (app instalado): tocam com a tela
 * desligada e o app fechado. Aqui só o plano — quais avisos, quando e com que
 * texto —; quem agenda é nativeAlarms.js.
 *
 * Regras:
 * - Boleto em aberto: 10, 7 e 1 dia antes, às 09:30.
 * - No dia do vencimento: 09:30 e repete a cada 2 horas até 17:30.
 * - Vencido: todo dia, 09:30 e a cada 2 horas até 17:30, até a baixa.
 * - Pagamento recorrente da Equipe ainda não lançado: no dia, 09:30 e repete.
 * - Nota fiscal de MEI pendente: a partir de 2 dias depois do Pix, todo dia às 09:30.
 * O plano é refeito a cada mudança, então o horizonte "anda" sozinho.
 */
import { eventAlarms, eventWhen } from "./events.js";
import { ALERT_STEPS, billRemaining, isBillSettled } from "./finance.js";
import { brl, parseDay, toISODay } from "./format.js";
import { TEAM_CATEGORY, matchesRule } from "./team.js";
import { invoiceNagStart, pendingInvoices } from "./invoices.js";

export const ALARM_HOUR = 9;
export const ALARM_MINUTE = 30;
/** No dia do vencimento e em atraso o alarme repete: 09:30, 11:30, 13:30, 15:30 e 17:30. */
export const REPEAT_EVERY_HOURS = 2;
export const LAST_REPEAT_HOUR = 17;
export const HORIZON_DAYS = 21;
/** iOS guarda no máximo 64 avisos agendados por app: fica uma folga. */
export const MAX_ALARMS = 60;
/** Compromissos entram mesmo com muitas contas atrasadas lotando a fila (o servidor aceita até 62 dias). */
const MAX_EVENT_ALARMS = 24;
const EVENT_HORIZON_DAYS = 60;

const at = (iso, hour = ALARM_HOUR) => {
  const date = parseDay(iso);
  date.setHours(hour, ALARM_MINUTE, 0, 0);
  return date;
};

/** Horários do dia em que o alarme insiste: [9, 11, 13, 15, 17]. */
export const REPEAT_HOURS = Array.from(
  { length: Math.floor((LAST_REPEAT_HOUR - ALARM_HOUR) / REPEAT_EVERY_HOURS) + 1 },
  (_, i) => ALARM_HOUR + i * REPEAT_EVERY_HOURS,
);

/** O mesmo aviso em cada horário de repetição; o primeiro mantém o id de sempre. */
function repeated(key, iso, alarm) {
  return REPEAT_HOURS.map((hour, i) => ({
    ...alarm,
    id: alarmId(i === 0 ? key : `${key}@${hour}`),
    at: at(iso, hour),
  }));
}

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
  const label = bill.receivable
    ? "A receber"
    : bill.category === TEAM_CATEGORY || bill.payeeId
      ? "Pagamento da equipe"
      : "Boleto";
  const diff = Math.round((parseDay(dueIso) - parseDay(dayIso)) / 86_400_000);
  const when = diff < 0 ? "em atraso" : diff === 0 ? "vence hoje" : diff === 1 ? "vence amanhã" : `vence em ${diff} dias`;
  return {
    title: `${label}: ${bill.creditor}`,
    body: bill.receivable
      ? `${brl(billRemaining(bill))} para receber — ${when}.`
      : `${brl(billRemaining(bill))} em aberto — ${when}.`,
  };
}

/**
 * @returns Array<{ id, at: Date, title, body, billId? }> em ordem de horário,
 *   só no futuro, até MAX_ALARMS.
 */
function eventPlan(events, now) {
  const limit = new Date(now.getTime() + EVENT_HORIZON_DAYS * 86_400_000);
  return events
    .flatMap((event) =>
      eventAlarms(event).map(({ step, at: when }) => ({
        id: alarmId(`event:${event.id}:${step}`),
        at: when,
        title: `Compromisso: ${event.title}`,
        body: `${eventWhen(event, when)}.${event.notes ? ` ${event.notes}` : ""}`.replace(/^./, (c) => c.toUpperCase()),
      })),
    )
    .filter((alarm) => alarm.at > now && alarm.at < limit)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_EVENT_ALARMS);
}

export function plannedAlarms({ bills = [], people = [], receivables = [], events = [] }, now = new Date()) {
  const todayIso = toISODay(now);
  const lastIso = addDays(todayIso, HORIZON_DAYS);
  const plan = [];

  // Vencidos: um aviso por dia somando todos, para não lotar a fila do celular.
  const overdueByDay = new Map();
  const lateToReceive = new Map();
  const items = [...bills, ...receivables.map((item) => ({ ...item, receivable: true }))];
  for (const bill of items) {
    if (isBillSettled(bill) || !(billRemaining(bill) > 0) || !bill.dueDate) continue;
    for (const step of ALERT_STEPS) {
      const iso = addDays(bill.dueDate, -step);
      if (iso < todayIso || iso > lastIso) continue;
      const alarm = { billId: bill.id, ...billText(bill, iso, bill.dueDate) };
      const key = `bill:${bill.id}:${iso}`;
      if (step === 0) plan.push(...repeated(key, iso, alarm));
      else plan.push({ id: alarmId(key), at: at(iso), ...alarm });
    }
    const byDay = bill.receivable ? lateToReceive : overdueByDay;
    for (let iso = addDays(bill.dueDate, 1); iso <= lastIso; iso = addDays(iso, 1)) {
      if (iso < todayIso) continue;
      const list = byDay.get(iso) ?? [];
      list.push(bill);
      byDay.set(iso, list);
    }
  }
  // A receber atrasado: um lembrete por dia às 09:30 (sem repetir).
  for (const [iso, list] of lateToReceive) {
    const total = list.reduce((sum, item) => sum + billRemaining(item), 0);
    plan.push({
      id: alarmId(`late-receive:${iso}`),
      at: at(iso),
      title: list.length === 1 ? `${list[0].creditor} está te devendo` : `${list.length} valores a receber atrasados`,
      body: `${brl(total)} para receber. Marque "Recebi" no Clézio quando entrar.`,
    });
  }
  for (const [iso, list] of overdueByDay) {
    const total = list.reduce((sum, bill) => sum + billRemaining(bill), 0);
    plan.push(
      ...repeated(`overdue:${iso}`, iso, {
        title: list.length === 1 ? `Em atraso: ${list[0].creditor}` : `${list.length} contas em atraso`,
        body: `${brl(total)} em aberto. Dê baixa no Clézio quando pagar.`,
        ...(list.length === 1 ? { billId: list[0].id } : {}),
      }),
    );
  }

  // Recorrentes da Equipe que ainda não viraram pagamento lançado.
  const launched = new Set(bills.filter((bill) => bill.payeeId).map((bill) => `${bill.payeeId}:${bill.dueDate}`));
  for (const person of people) {
    if (!person.active || !person.recurring || !(person.agreedAmount > 0)) continue;
    for (let iso = todayIso; iso <= lastIso; iso = addDays(iso, 1)) {
      if (!matchesRule(person, parseDay(iso)) || launched.has(`${person.id}:${iso}`)) continue;
      plan.push(
        ...repeated(`person:${person.id}:${iso}`, iso, {
          title: `Pagamento da equipe: ${person.name}`,
          body: `${brl(person.agreedAmount)} para pagar hoje.`,
        }),
      );
    }
  }

  // Nota fiscal de MEI paga sem a nota: depois de 2 dias, um aviso por dia (09:30) até anexar.
  const invoices = pendingInvoices(bills);
  if (invoices.length) {
    for (let iso = todayIso; iso <= lastIso; iso = addDays(iso, 1)) {
      const due = invoices.filter((bill) => invoiceNagStart(bill) <= iso);
      if (!due.length) continue;
      plan.push({
        id: alarmId(`invoice:${iso}`),
        at: at(iso),
        title: due.length === 1 ? `Nota fiscal pendente: ${due[0].creditor}` : `${due.length} notas fiscais pendentes`,
        body:
          due.length === 1
            ? `Pix de ${brl(due[0].paidAmount || due[0].totalAmount)} pago sem a nota. Anexe no Clézio ou peça pelo link do funcionário.`
            : `Pix pagos sem a nota (${due.map((bill) => bill.creditor).slice(0, 3).join(", ")}). Anexe no Clézio.`,
        ...(due.length === 1 ? { billId: due[0].id } : {}),
      });
    }
  }

  const fromEvents = eventPlan(events, now);
  const byTime = (a, b) => a.at - b.at || a.id - b.id;
  const rest = plan.filter((alarm) => alarm.at > now).sort(byTime).slice(0, MAX_ALARMS - fromEvents.length);
  return [...fromEvents, ...rest].sort(byTime);
}
