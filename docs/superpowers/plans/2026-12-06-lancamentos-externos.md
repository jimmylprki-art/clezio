# Lançamentos externos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Formulário por link (no Worker) para outra pessoa lançar contas de fornecedores e da equipe; o Clézio importa como "A pagar" e devolve o status (pago/pendente) para o formulário.

**Architecture:** O Worker `clezio-ia` ganha rotas `/lancar` e `/api/*` com um armazenamento (D1 em produção, memória nos testes) atrás de uma interface `store`. No app, regras puras em `src/lib/externalInbox.js` convertem lançamentos em boletos e boletos em status; o provider faz a sincronização (buscar, confirmar, publicar lista, enviar status com fila).

**Tech Stack:** Cloudflare Workers + D1 (grátis), React 19, Vitest. Sem dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-06-lancamentos-externos-design.md`

## Global Constraints
- O link do funcionário só envia e lê lançamentos do próprio link; nunca lê dados do dono.
- `OWNER_KEY` só no aparelho do dono (localStorage `clezio.external.v1`), nunca no estado sincronizável nem no build.
- Foto: JPEG comprimido no formulário, no máximo 550 000 caracteres base64; não é salva no celular do dono.
- Valores digitados passam por `parseMoney`; datas são locais (`AAAA-MM-DD`).
- Gate: `npm run verify` verde no CI.

## Review Focus
- Funcionário escolhe funcionário/freelancer que não está na lista publicada → recusado (400).
- Mesmo lançamento buscado duas vezes (confirmação falhou) → não duplica (`externalId`).
- Baixa feita sem internet → status entra na fila e vai na próxima sincronização.
- Lançamento excluído no Clézio → aparece "Cancelado" no formulário.
- Código do link errado/antigo → 403 tanto na página quanto na API.

---

### Task 1: Worker — armazenamento, rotas e formulário
**Files:** Create `worker/src/store.js`, `worker/src/inbox.js`, `worker/src/form.js`, `worker/src/inbox.test.js`; Modify `worker/src/index.js`, `worker/wrangler.toml`, `worker/README.md`.

**Interfaces — Produces:**
- `createMemoryStore()` / `createD1Store(db)` com `insertEntry(e)`, `listForForm(nowISO)`, `listPending()`, `markImported(ids, at)`, `setStatus(updates)`, `getPhoto(id)`, `getPayees()`, `setPayees(list)`.
- Rotas: `GET /lancar?c=`, `GET /api/payees?c=`, `GET /api/entries?c=`, `POST /api/inbox?c=`; com `Authorization: Bearer OWNER_KEY`: `GET /api/inbox`, `POST /api/inbox/ack {ids}`, `PUT /api/payees {payees}`, `POST /api/status {updates:[{id,status,paidAmount,paidAt}]}`, `GET /api/photo/:id`, `GET /api/link`.
- Lançamento: `{id, createdAt, submittedBy, kind: supplier|employee|freelancer, payeeId|null, payeeName, amount, dueDate, method: pix|boleto|dinheiro|transferencia, description, pixKey, boletoCode, hasPhoto, status: pending|partial|paid|cancelled, paidAmount, paidAt}`.

- [ ] Testes (memória): código errado → 403; envio válido → 201 e aparece em `/api/entries` (sem foto) e em `/api/inbox` do dono; funcionário fora da lista → 400; fornecedor novo aceito; valor ≤ 0, data inválida, forma inválida → 400; foto grande → 413; `ack` some de `/api/inbox`; `status` muda o que o formulário vê; chave do dono errada → 401; `/api/link` devolve a URL com o código; página `/lancar` com código certo → 200 HTML, errado → 403.
- [ ] Implementar; rodar; commit `feat(worker): formulário de lançamentos e caixa de entrada`.

### Task 2: App — regras puras e fornecedores
**Files:** Create `src/lib/externalInbox.js`, `src/lib/__tests__/externalInbox.test.js`; Modify `src/lib/team.js` (tipo `supplier`, categoria `Fornecedores`), `src/lib/finance.js` (Essenciais + cor), `src/data/manifesto.json`, `src/state/initialState.js` (migração da categoria; `normalizeBill` preserva `externalId`, `externalMeta`).

**Interfaces — Produces:**
- `entryToBill(entry, people) -> { bill, newPerson|null }`: boleto com `externalId`, `externalMeta {submittedBy, createdAt, method, pixKey, boletoCode, hasPhoto}`, `payeeId`, categoria por tipo; fornecedor sem cadastro vira `newPerson` (kind `supplier`, `notes: "veio por lançamento"`), e um fornecedor com o mesmo nome (sem acento/maiúscula) é reaproveitado.
- `billStatusUpdate(bill) -> {id, status, paidAmount, paidAt}` (paidAt = data da última baixa).
- `payeesForPublish(people) -> [{id, name, kind, preferredMethod}]` só ativos, sem chave Pix de funcionário.
- `mergeImported(state, entries) -> {state, importedIds}` idempotente por `externalId`.
- [ ] Testes → implementar → commit.

### Task 3: App — sincronização e telas
**Files:** Create `src/lib/externalSync.js` (fetch: `fetchInbox`, `ackInbox`, `publishPayees`, `sendStatus`, `getLink`, fila em localStorage); Modify `src/state/FinanceProvider.jsx` (ciclo: ao abrir, a cada 5 min e por ação; status ao pagar/desfazer/excluir), `src/components/Preferences.jsx` (seção Lançamentos externos), `src/components/Team.jsx` (Fornecedores, "lançado por", Ver nota), `src/lib/tabs.js` (rótulo "Equipe & Fornecedores").
- [ ] Testes de `externalSync` com fetch simulado (fila reenviada; erro de rede não perde status) → implementar → CI verde → commit.

### Task 4: Revisão final, PR e instruções de deploy
- [ ] Revisor independente; correções; PR; passos do dono (D1, secrets, deploy, colar a chave no app).
