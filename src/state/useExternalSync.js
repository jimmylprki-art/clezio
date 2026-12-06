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
import { mergeImported, payeesForPublish, statusChanges, statusMap } from "../lib/externalInbox.js";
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

/**
 * `ready`: o estado é o de verdade (no modo local, sempre; com a nuvem, só
 * depois do login e do primeiro snapshot). Antes disso nada é buscado,
 * publicado ou enviado — senão lançamentos seriam importados num estado
 * provisório e perdidos, e a lista de quem recebe seria apagada no Worker.
 */
export function useExternalSync(state, setState, ready = true) {
  const [config, setConfig] = useState(() => readExternalConfig(workerOrigin()));
  const [status, setStatus] = useState({ lastSync: null, imported: 0, error: null, pending: pendingStatusCount() });
  const client = useMemo(() => createExternalClient(config), [config]);
  const busy = useRef(false);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const readyRef = useRef(ready);
  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);
  const publishedRef = useRef(null);

  const syncNow = useCallback(async () => {
    if (!client.configured || busy.current || !readyRef.current) return;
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
        // fornecedores novos entram na lista publicada pelo efeito abaixo
        publishedRef.current = null;
      }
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
    if (!client.configured || !ready) return undefined;
    const first = setTimeout(syncNow, 1500);
    const interval = setInterval(syncNow, SYNC_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [client, syncNow, ready]);

  /* Cadastro mudou → publica a lista de quem recebe (com pequena espera). */
  const payeesJson = useMemo(() => JSON.stringify(payeesForPublish(state.people)), [state.people]);
  useEffect(() => {
    if (!client.configured || !ready || publishedRef.current === payeesJson) return undefined;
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
  }, [client, payeesJson, ready]);

  /* Pagamento externo mudou (baixa, desfazer) → status para o formulário.
   * Exclusão não passa por aqui: `removeBill` põe "cancelado" na fila. */
  const previousRef = useRef(null);
  useEffect(() => {
    if (!ready) {
      previousRef.current = null; // estado provisório: recomeça a comparação depois
      return;
    }
    const current = statusMap(state.bills);
    const previous = previousRef.current;
    previousRef.current = current;
    const changes = previous ? statusChanges(previous, current) : [];
    if (changes.length) queueStatus(changes);
    if (client.configured && pendingStatusCount()) {
      flushStatusQueue(client).then(() => setStatus((prev) => ({ ...prev, pending: pendingStatusCount() })));
    }
  }, [state.bills, client, ready]);

  const saveConfig = useCallback((next) => {
    saveExternalConfig(next);
    setConfig(readExternalConfig(workerOrigin()));
  }, []);

  const getLink = useCallback(() => client.getLink(), [client]);
  const getPhoto = useCallback((id) => client.getPhoto(id), [client]);

  return useMemo(
    () => ({ config, configured: client.configured, status, saveConfig, syncNow, getLink, getPhoto }),
    [config, client, status, saveConfig, syncNow, getLink, getPhoto],
  );
}
