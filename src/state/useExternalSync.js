/**
 * Sincronização dos lançamentos externos com o Worker.
 *
 * - Busca a caixa de entrada ao abrir, a cada 5 min e quando pedido;
 *   importa (sem duplicar) e confirma no Worker.
 * - Publica a lista de quem recebe sempre que o cadastro muda.
 * - Quando um pagamento que veio do link muda (baixa, desfazer, excluir),
 *   envia o status para o formulário; sem internet, vai para a fila.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { billStatusUpdate, mergeImported, payeesForPublish } from "../lib/externalInbox.js";
import {
  createExternalClient,
  flushStatusQueue,
  pendingStatusCount,
  queueStatus,
  readExternalConfig,
  saveExternalConfig,
} from "../lib/externalSync.js";

const SYNC_EVERY_MS = 5 * 60_000;

function workerOrigin() {
  try {
    const url = import.meta.env.VITE_AI_PROXY_URL;
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
}

const statusKey = (update) => `${update.status}|${update.paidAmount}|${update.paidAt ?? ""}`;

function statusMap(bills) {
  const map = new Map();
  for (const bill of bills) {
    const update = billStatusUpdate(bill);
    if (update) map.set(update.id, update);
  }
  return map;
}

export function useExternalSync(state, setState) {
  const [config, setConfig] = useState(() => readExternalConfig(workerOrigin()));
  const [status, setStatus] = useState({ lastSync: null, imported: 0, error: null, pending: pendingStatusCount() });
  const client = useMemo(() => createExternalClient(config), [config]);
  const busy = useRef(false);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const syncNow = useCallback(async () => {
    if (!client.configured || busy.current) return;
    busy.current = true;
    try {
      const entries = await client.fetchInbox();
      let importedIds = [];
      if (entries.length) {
        // Calcula fora do setState para saber o que confirmar; o setState
        // repete a junção sobre o estado mais novo (idempotente por externalId).
        importedIds = mergeImported(stateRef.current, entries).importedIds;
        setState((prev) => mergeImported(prev, entries).state);
        await client.ack(importedIds);
      }
      await client.publishPayees(payeesForPublish(stateRef.current.people));
      await flushStatusQueue(client);
      setStatus({ lastSync: new Date().toISOString(), imported: importedIds.length, error: null, pending: pendingStatusCount() });
    } catch (error) {
      setStatus((prev) => ({
        ...prev,
        error: error?.status === 401 ? "Chave do dono incorreta." : "Sem conexão com o servidor de lançamentos.",
        pending: pendingStatusCount(),
      }));
    } finally {
      busy.current = false;
    }
  }, [client, setState]);

  /* Ao abrir, ao trocar a configuração e a cada 5 minutos. */
  useEffect(() => {
    if (!client.configured) return undefined;
    const first = setTimeout(syncNow, 1500);
    const interval = setInterval(syncNow, SYNC_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [client, syncNow]);

  /* Cadastro mudou → publica a lista de quem recebe (com pequena espera). */
  const payeesJson = useMemo(() => JSON.stringify(payeesForPublish(state.people)), [state.people]);
  const publishedRef = useRef(null);
  useEffect(() => {
    if (!client.configured || publishedRef.current === payeesJson) return undefined;
    const timer = setTimeout(() => {
      client
        .publishPayees(JSON.parse(payeesJson))
        .then(() => {
          publishedRef.current = payeesJson;
        })
        .catch(() => {
          /* tenta de novo na próxima sincronização */
        });
    }, 1200);
    return () => clearTimeout(timer);
  }, [client, payeesJson]);

  /* Pagamento externo mudou → status para o formulário. */
  const previousRef = useRef(null);
  useEffect(() => {
    const current = statusMap(state.bills);
    const previous = previousRef.current;
    previousRef.current = current;
    if (!previous) return; // primeira leitura: só registra
    const changes = [];
    for (const [id, update] of current) {
      if (!previous.has(id) || statusKey(previous.get(id)) !== statusKey(update)) {
        // recém-importado e ainda pendente: o formulário já mostra "Pendente"
        if (!previous.has(id) && update.status === "pending") continue;
        changes.push(update);
      }
    }
    for (const [id, update] of previous) {
      if (!current.has(id)) changes.push({ ...update, status: "cancelled", paidAt: null });
    }
    if (!changes.length) return;
    queueStatus(changes);
    if (client.configured) {
      flushStatusQueue(client).then(() => setStatus((prev) => ({ ...prev, pending: pendingStatusCount() })));
    }
  }, [state.bills, client]);

  const saveConfig = useCallback((next) => {
    saveExternalConfig(next);
    setConfig(readExternalConfig(workerOrigin()));
  }, []);

  return useMemo(
    () => ({
      config,
      configured: client.configured,
      status,
      saveConfig,
      syncNow,
      getLink: () => client.getLink(),
      getPhoto: (id) => client.getPhoto(id),
    }),
    [config, client, status, saveConfig, syncNow],
  );
}
