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
import { mergeImported, mergeRegistrations, payeesForPublish, statusChanges, statusMap } from "../lib/externalInbox.js";
import { invoiceAttached, invoiceRequestsForPublish } from "../lib/invoices.js";
import { storeLinkInvoice } from "../lib/linkInvoices.js";
import { normalizeBill } from "./initialState.js";
import {
  createExternalClient,
  flushStatusQueue,
  pendingStatusCount,
  queueStatus,
  readExternalConfig,
  saveExternalConfig,
} from "../lib/externalSync.js";

// A cada minuto com o app visível; com o app em segundo plano, não busca.
const SYNC_EVERY_MS = 60_000;

const isVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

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
export function useExternalSync(state, setState, ready = true, getToken = null) {
  const [config, setConfig] = useState(() => readExternalConfig(workerOrigin()));
  const [status, setStatus] = useState({
    lastSync: null,
    imported: 0,
    error: null,
    pending: pendingStatusCount(),
    syncing: false,
    notOwner: false,
  });
  // Sem chave colada, vale o login: a conta dona recebe em qualquer aparelho.
  const client = useMemo(
    () => createExternalClient({ ...config, getToken: config.ownerKey ? null : getToken }),
    [config, getToken],
  );
  const usesLogin = !config.ownerKey;
  // Conta que não é dona do link: para de perguntar ao servidor sozinho.
  const notOwnerRef = useRef(false);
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

  const syncNow = useCallback(async ({ auto = false } = {}) => {
    if (!client.configured || busy.current) return;
    if (!readyRef.current) {
      // Toque no botão antes da conta carregar: diz o motivo em vez de ficar parado.
      if (!auto) setStatus((prev) => ({ ...prev, error: "Carregando sua conta da nuvem… tente de novo em instantes." }));
      return;
    }
    if (auto && notOwnerRef.current) return;
    busy.current = true;
    setStatus((prev) => ({ ...prev, syncing: true }));
    try {
      const { entries, registrations, invoices } = await client.fetchAll();
      let importedIds = [];
      if (entries.length) {
        // Calcula fora do setState para saber o que confirmar; o setState
        // repete a junção sobre o estado mais novo (idempotente por externalId).
        importedIds = mergeImported(stateRef.current, entries).importedIds;
        setState((prev) => mergeImported(prev, entries).state);
        // fornecedores novos entram na lista publicada pelo efeito abaixo
        publishedRef.current = null;
      }
      // Cadastros do link: pessoa nova entra; chave Pix trocada espera o dono aceitar.
      let registrationIds = [];
      if (registrations.length) {
        registrationIds = mergeRegistrations(stateRef.current, registrations).importedIds;
        setState((prev) => mergeRegistrations(prev, registrations).state);
        publishedRef.current = null;
      }
      // Notas fiscais anexadas no link: viram comprovante e dão baixa na pendência.
      const invoiceIds = [];
      for (const invoice of invoices) {
        const bill = stateRef.current.bills.find((item) => item.id === invoice.id);
        if (!bill || bill.invoiceId) {
          invoiceIds.push(invoice.id);
          continue;
        }
        try {
          const invoiceId = await storeLinkInvoice(await client.getInvoicePhoto(invoice.id), bill);
          setState((prev) => ({
            ...prev,
            bills: prev.bills.map((item) => (item.id === invoice.id ? normalizeBill({ ...item, ...invoiceAttached(invoiceId, "link") }) : item)),
          }));
          invoiceIds.push(invoice.id);
        } catch {
          /* sem login ou sem conexão: tenta de novo na próxima sincronização */
        }
      }
      if (importedIds.length || registrationIds.length || invoiceIds.length) {
        await client.ack(importedIds, { registrationIds, invoiceIds });
      }
      await flushStatusQueue(client);
      notOwnerRef.current = false;
      setStatus({
        lastSync: new Date().toISOString(),
        imported: importedIds.length + registrationIds.length + invoiceIds.length,
        error: null,
        pending: pendingStatusCount(),
        syncing: false,
        notOwner: false,
      });
    } catch (error) {
      notOwnerRef.current = error?.status === 401 && usesLogin;
      setStatus((prev) => ({
        ...prev,
        error:
          error?.status === 401
            ? usesLogin
              ? "Esta conta não recebe os lançamentos do link."
              : "Chave do dono incorreta."
            : "Sem conexão com o servidor de lançamentos.",
        notOwner: error?.status === 401 && usesLogin,
        pending: pendingStatusCount(),
        syncing: false,
      }));
    } finally {
      busy.current = false;
    }
  }, [client, setState, usesLogin]);

  /* Ao abrir, ao trocar a configuração, a cada minuto com o app na tela e
   * sempre que o app volta para a frente (troca de aplicativo no celular). */
  useEffect(() => {
    if (!client.configured || !ready) return undefined;
    const first = setTimeout(() => syncNow(), 1500);
    const interval = setInterval(() => {
      if (isVisible()) syncNow({ auto: true });
    }, SYNC_EVERY_MS);
    const onReturn = () => {
      if (isVisible()) syncNow({ auto: true });
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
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

  /* Notas fiscais pendentes mudaram → lista "Notas fiscais pendentes" do link. */
  const invoicesJson = useMemo(() => JSON.stringify(invoiceRequestsForPublish(state.bills)), [state.bills]);
  const invoicesPublishedRef = useRef(null);
  useEffect(() => {
    if (!client.configured || !ready || invoicesPublishedRef.current === invoicesJson) return undefined;
    const timer = setTimeout(() => {
      client
        .publishInvoices(JSON.parse(invoicesJson))
        .then(() => {
          invoicesPublishedRef.current = invoicesJson;
        })
        .catch(() => {
          /* servidor antigo ou sem conexão: tenta de novo na próxima mudança */
        });
    }, 1500);
    return () => clearTimeout(timer);
  }, [client, invoicesJson, ready]);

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
  const rotateLink = useCallback(() => client.rotateLink(), [client]);
  const getPhoto = useCallback((id) => client.getPhoto(id), [client]);

  return useMemo(
    () => ({ config, configured: client.configured, status, saveConfig, syncNow, getLink, rotateLink, getPhoto }),
    [config, client, status, saveConfig, syncNow, getLink, rotateLink, getPhoto],
  );
}
