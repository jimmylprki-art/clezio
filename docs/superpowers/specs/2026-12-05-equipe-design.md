# Equipe — registro de pagamentos Pix a funcionários e freelancers

Data: 2026-12-05 · Status: aguardando aprovação

## Por quê
O usuário paga funcionários e freelancers por Pix e quer **registrar** isso no Clézio: quem é a pessoa (dados e chave Pix), o que já foi pago, o que falta pagar e um histórico do que foi feito. Por enquanto é um teste da ideia.

## Objetivos
- Cadastrar pessoas da equipe (funcionário ou freelancer) com os dados de pagamento.
- Lançar pagamentos para uma pessoa, na categoria **Equipe**, com status **pago / falta pagar / atrasado**.
- Mostrar o histórico de cada pessoa: cada pagamento com data e valor, incluindo pagamentos em partes.
- Os pagamentos da equipe entram no "falta pagar" do mês, nos alertas de vencimento e no Secretário.
- **Recorrência:** quem recebe todo mês tem o pagamento criado automaticamente pela data do cadastro, e o **alarme toca** até ele ser registrado como pago.

## Fora do escopo (por enquanto)
- Enviar Pix ou gerar QR Code / Copia e Cola. **É só registro.**
- Integração com banco, folha de pagamento, INSS/FGTS, recibos.
- Recorrência quinzenal ou com regras de feriado.

## Anti-objetivos
- Duplicar a lógica de boletos: status, atraso e pagamento parcial já existem e são testados.
- Perder o histórico de uma pessoa ao editar ou remover o cadastro dela.

## Abordagens consideradas
- **A. Pagamento = boleto da categoria Equipe ligado à pessoa (escolhida).** Reaproveita status, atraso, pagamento parcial, alertas, saldo do mês e Secretário. Custo: esses pagamentos também aparecem em Boletos (com filtro).
- B. Módulo Equipe separado: tudo isolado, mas refaz status/atraso/totais e fica fora do saldo e dos alertas sem duplicar código.
- C. Só categoria nova com nome em observação: sem cadastro nem histórico por pessoa; não atende.

## Design
**Dados**
- `state.people[]`: `id`, `name`, `kind` (`employee` | `freelancer`), `role` (função), `pixKeyType` (CPF, CNPJ, e-mail, telefone, aleatória), `pixKey`, `document` (CPF/CNPJ, opcional), `phone`, `agreedAmount` (valor combinado, sugerido ao lançar), `notes`, `active`, `recurring` (pagamento recorrente), `frequency` (`monthly` | `weekly` | `daily`), `paymentDay` (1–31, mensal), `weekday` (0–6, semanal), `weekdays[]` (dias trabalhados, diária; padrão seg–sex), `startDate` (data do cadastro), `generatedDates[]` (vencimentos já criados).

**Recorrência**
- Mensal: vence no `paymentDay` (dia 31 em mês curto vira o último dia). Semanal: no `weekday`. Diária: em cada dia de `weekdays`.
- O app cria os pagamentos com vencimento de `startDate` até hoje + antecedência (mensal 10 dias, semanal 7, diária 1), para o primeiro alarme não se perder. Valor = combinado. Descrição: "Pagamento dezembro/2026", "Semana de 07/12", "Diária 07/12".
- Nunca cria antes do cadastro, olha no máximo 60 dias para trás e cria cada vencimento uma vez só (`generatedDates`): se o usuário apagar um pagamento, ele não volta.
- Roda ao abrir o app, a cada verificação de alarme (30 s) e ao salvar o cadastro.

**Alarme**
- Usa a escada existente: 10 e 7 dias antes, 1 dia antes, no dia e em atraso até quitar. A notificação diz "Pagamento da equipe: <nome>" em vez de "Boleto".
- Categoria nova **Equipe** com subcategorias **Funcionários** e **Freelancers**. Ela é acrescentada também aos estados já salvos.
- Pagamento = boleto com `payeeId`, `paymentMethod: "pix"`, categoria Equipe e subcategoria pelo tipo da pessoa. O nome da pessoa vai em `creditor`, para o histórico sobreviver mesmo se ela for removida.
- **Histórico de baixas:** todo boleto passa a guardar `payments[]` (`date`, `amount`) a cada baixa. Hoje só existe o total pago, sem data. "Reabrir" limpa a lista.

**Tela "Equipe"** (nova aba)
- Lista de pessoas com: tipo, chave Pix, **falta pagar** e **pago no mês**. Um botão "Adicionar pessoa".
- Formulário de cadastro/edição com os campos acima.
- Detalhe da pessoa:
  - "Novo pagamento": valor (sugere o combinado), vencimento e descrição, ex.: "Salário dezembro", "Diária 05/12".
  - Pendentes com o botão "Registrar Pix pago", que aceita pagamento parcial.
  - Histórico completo, de todos os meses, com data e valor de cada baixa.
- Remover pessoa: o cadastro sai e os pagamentos continuam no histórico e nos boletos.

**Integrações**
- Boletos: filtro para esconder ou mostrar Equipe.
- 50/30/20: Equipe conta como **Essenciais** (decisão minha: é obrigação fixa; dá para mudar).
- Secretário local: "quanto falta pagar pra equipe?" responde com o total e quem está pendente.

## Fica para quem implementar
Layout exato da tela e o ícone da aba. A barra inferior passa de 5 para 6 abas: conferir no celular.
