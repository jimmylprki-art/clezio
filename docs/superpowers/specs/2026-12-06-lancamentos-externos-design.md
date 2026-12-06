# Lançamentos externos — fornecedores e pessoas a pagar, alimentados por outra pessoa

Data: 2026-12-06 · Status: aguardando aprovação

## Por quê
O Clézio é um assistente pessoal de uso geral. O foco agora é o controle de pagamentos:
outra pessoa (um funcionário de confiança) registra, de fora do celular do dono, o que
precisa ser pago — **fornecedores** (quem entrega mercadoria ou presta serviço) e
**pessoas da equipe** — e o dono vê no Clézio o que falta pagar e o que já pagou.

## Objetivos
- Cadastro de **fornecedores** ao lado de funcionários e freelancers.
- Um **link de formulário** que o funcionário abre no próprio celular, sem login, para lançar:
  quem recebe, valor, vencimento, forma de pagamento, descrição e foto da nota.
- Os lançamentos chegam sozinhos ao Clézio do dono como **"A pagar"**, com alarme de vencimento.
- O dono registra o pagamento (Pix, boleto…) e tudo fica no **histórico** com data.
- **O formulário mostra o status** de cada lançamento feito pelo link: pendente, pago em parte ou pago (com data) — atualizado quando o dono dá baixa no Clézio.

## Fora do escopo
- O funcionário editar ou apagar lançamentos; login próprio (opção B, recusada).
- Login, contas por funcionário, nuvem do Firebase.
- Enviar Pix ou pagar boleto pelo app (continua só registro).
- Avisar o dono por notificação no instante em que chega um lançamento.

## Anti-objetivos
- O link do funcionário **nunca** lê dados do dono fora do que foi lançado pelo próprio link (saldo, boletos, cartões, salários).
- Chave do dono nunca vai no código do site nem no link.
- Foto de nota não pode lotar o armazenamento do celular do dono.

## Abordagens consideradas
- **1. Caixa de entrada no Cloudflare (escolhida):** o Worker gratuito que já serve a IA ganha o formulário e um banco D1 gratuito. Grátis, sem cartão, independente do Firebase.
- 2. Firestore com área só de escrita: depende de ligar a nuvem; foto exigiria Storage (plano Blaze).
- 3. Google Form + Planilha: a planilha teria de ser pública (vaza valores) e o formulário não conhece os fornecedores.

## Design
**Duas chaves (secrets do Worker)**
- `OWNER_KEY`: só o dono. O Clézio guarda no aparelho (Preferências → Lançamentos externos), nunca no build.
- `SUBMIT_CODE`: vai no link do funcionário. Só permite **enviar** e ver a lista de nomes (quem recebe). Trocar o código invalida o link antigo.

**Worker (mesmo `clezio-ia`, novas rotas)**
- `GET /lancar?c=CÓDIGO` → página do formulário (HTML próprio, celular primeiro).
- `GET /api/entries?c=CÓDIGO` → lançamentos feitos pelo link nos últimos 60 dias, com status (pendente / parcial / pago / cancelado), valor pago e data do pagamento. Sem foto.
- `GET /api/payees?c=CÓDIGO` → lista de quem recebe: nome, tipo (fornecedor/funcionário/freelancer) e forma de pagamento preferida. Sem valores, sem chave Pix de funcionário.
- `POST /api/inbox?c=CÓDIGO` → grava um lançamento.
- Rotas do dono, com `Authorization: Bearer OWNER_KEY`, só a partir do site:
  `GET /api/inbox` (pendentes de importar) · `POST /api/inbox/ack` (marca importados) ·
  `PUT /api/payees` (publica a lista) · `POST /api/status` (status de lançamentos: id, status, valor pago, data) · `GET /api/photo/:id` (foto da nota) · `GET /api/link` (URL do formulário).
- D1: tabela `inbox` (id, criado_em, quem_lançou, tipo, payee_id, payee_nome, valor, vencimento, forma, descrição, chave_pix, linha_digitável, foto, importado_em, status, valor_pago, pago_em) e `payees` (JSON único).
- Limites: 30 envios/min por IP; foto ≤ 400 KB (o formulário comprime para JPEG ~1280 px); textos curtos.

**Formulário (funcionário)**
- Campos: seu nome (lembrado no aparelho), **para quem** (lista com busca; fornecedor novo pode ser digitado; funcionário/freelancer só da lista), valor, vencimento (padrão hoje), forma (Pix, boleto, dinheiro, transferência), chave Pix ou linha digitável quando fizer sentido, descrição, foto da nota (câmera).
- Depois de enviar: "Enviado ✓" com o resumo e botão "Lançar outro".
- Aba **Lançamentos**: lista dos últimos 60 dias de todos que usam o link, com filtro Pendentes / Pagos, mostrando quem recebe, valor, vencimento (e atraso) e status — Pendente, Pago em parte (quanto), Pago (data) ou Cancelado.

**Clézio (dono)**
- Equipe ganha o tipo **Fornecedor** (categoria nova **Fornecedores**, conta como Essenciais). A aba passa a se chamar "Equipe & Fornecedores".
- Preferências → **Lançamentos externos**: endereço do Worker (já preenchido com o da IA), campo da chave do dono, botão **"Copiar link para o funcionário"**, status da última busca.
- Busca a caixa de entrada ao abrir, a cada 5 min e no botão "Buscar agora". Cada lançamento vira um pagamento em aberto (mesmo modelo de boleto: status, baixa parcial, alarme, histórico) com `externalId` para nunca duplicar; depois confirma a importação no Worker.
- Fornecedor digitado que não existe vira cadastro novo (tipo fornecedor) marcado "veio por lançamento".
- Pagamento externo mostra "lançado por <nome> em <data>" e, se houver, botão **Ver nota** (foto buscada sob demanda; não fica salva no celular).
- Quando o cadastro muda, o Clézio publica a lista de quem recebe no Worker.
- Ao dar baixa, desfazer baixa ou excluir um pagamento que veio do link, o Clézio envia o novo status ao Worker na hora; o que falhar fica numa fila e vai na próxima busca (ao abrir e a cada 5 min).

## Fica para quem implementar
Layout exato do formulário e da seção de Preferências; mensagens de erro; nomes das tabelas.
