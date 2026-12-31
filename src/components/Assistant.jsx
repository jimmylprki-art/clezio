import { moneyText } from "../lib/moneyMask.js";
import { useEffect, useRef, useState } from "react";
import {
  Bot,
  Camera,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Images,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  User,
  WifiOff,
} from "lucide-react";
import { useSpeech } from "../hooks/useSpeech.js";
import { customCategoryIdFor } from "../lib/customCategories.js";
import { barcodeIsValid } from "../lib/barcodeCheck.js";
import { manifesto } from "../lib/finance.js";
import { brl, parseMoney, toISODay, todayISO, uid } from "../lib/format.js";
import { extractFromImage, isAiEnabled, askSecretary, providerLabel } from "../lib/ai.js";
import { contextAsText } from "../lib/context.js";
import { parseMarkdown } from "../lib/miniMarkdown.js";
import { localAnswer } from "../lib/localAdvisor.js";
import { entryFromText, isEntryText, isEntryWithoutAmount, isSpendingText } from "../lib/voiceEntry.js";
import { parseDebt } from "../lib/freeEntry.js";
import { DIRECTIONS, debtCategoryFor } from "../lib/customCategories.js";
import { parseAmount } from "../lib/localAdvisor.js";
import { parseEvent } from "../lib/events.js";
import { ONE_INSTALLMENT, installmentBills, resolveDates } from "../lib/installments.js";
import { IMAGE_OR_PDF, isPdf, readPdf } from "../lib/pdf.js";
import EventModal from "./EventModal.jsx";
import InstallmentsField from "./InstallmentsField.jsx";
import { useFinance } from "../state/financeContext.js";
import { Badge, Button, Card, Field, IconButton, Input, Money, MoneyInput, Select, Textarea } from "./ui/primitives.jsx";
import { lastCategoryFor } from "../lib/supplierMemory.js";
import { agendaItems } from "../lib/agenda.js";
import { cleanBarcode } from "../lib/due.js";
import { PaymentModal } from "./Bills.jsx";
import { duplicateMessage, findDuplicateBill, findDuplicateExpense } from "../lib/duplicates.js";

const greetingFor = (name) => isAiEnabled
  ? `Oi, sou o ${name}. Fale ou digite um gasto, mande a foto de um boleto que eu leio os campos, ou pergunte sobre o seu mês.`
  : `Oi, sou o ${name} em modo local. Digite um gasto (“gastei 42,90 no mercado no nubank”) ou pergunte sobre o seu mês — respondo com os seus próprios números, sem internet.`;

// No iPhone, `capture` abre só a câmera; sem ele o sistema oferece câmera, fotos e arquivos.
const IS_IOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);

/**
 * Perguntas já consumidas, por id. Vive no módulo porque o StrictMode monta e
 * desmonta o componente duas vezes no desenvolvimento: um ref local seria
 * recriado e a mesma pergunta viraria duas respostas.
 */
const consumedAsks = new Set();

export default function Assistant({ pendingAsk, onPendingConsumed, autoCamera = false }) {
  const { state, cards, snapshot, buckets, categoryTree, customCategories, actions } = useFinance();
  const [messages, setMessages] = useState([{ id: "greeting", role: "assistant", text: greetingFor(state.settings.appName || "Clézio") }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [eventDraft, setEventDraft] = useState(null);
  const [draft, setDraft] = useState(null);
  const [debtDraft, setDebtDraft] = useState(null);
  const [imageName, setImageName] = useState(null);
  // Frase de gasto/dívida que veio sem valor: a próxima mensagem com número completa.
  const missingAmountRef = useRef(null);

  const fileRef = useRef(null);
  const galleryRef = useRef(null);
  const draftRef = useRef(null);
  const bottomRef = useRef(null);
  const sendRef = useRef(null);

  const push = (message) => setMessages((current) => [...current, { id: uid("msg"), ...message }]);

  const speech = useSpeech({ onResult: (transcript) => setInput(transcript) });

  /* --------------------------------------------------------------- envio */

  const send = async (rawText, promptId = null) => {
    const text = String(rawText ?? "").trim();
    if (!text || busy) return;

    push({ role: "user", text });
    setInput("");
    // Faltava só o valor da frase anterior: "gastei no mercado" → "150".
    let said = text;
    const waitingAmount = missingAmountRef.current;
    missingAmountRef.current = null;
    if (!promptId && waitingAmount && parseAmount(text) > 0 && !parseDebt(text) && !isSpendingText(text)) {
      said = `${waitingAmount} ${text}`;
    }

    // Dívida com pessoa ("o James me deve 50", "devo 200 pro James"): ficha de Me devem / Eu pago.
    const debt = promptId ? null : parseDebt(said);
    if (debt) {
      if (!(debt.amount > 0)) {
        missingAmountRef.current = said;
        push({
          role: "assistant",
          text: debt.direction === "receive" ? `Quanto ${debt.person} te deve?` : `Quanto você deve para ${debt.person}?`,
        });
        return;
      }
      const category = debtCategoryFor(customCategories, debt.direction, debt.person);
      setDraft(null);
      setDebtDraft({
        direction: debt.direction,
        creditor: debt.person,
        amount: debt.amount,
        dueDate: debt.date ?? toISODay(),
        notes: debt.description,
        categoryId: category?.id ?? "",
      });
      push({
        role: "assistant",
        text: `Entendi: ${debt.direction === "receive" ? `${debt.person} te deve` : `você deve para ${debt.person}`} ${brl(debt.amount)}${debt.description ? ` (${debt.description.toLowerCase()})` : ""}. Confira a ficha abaixo e toque em Salvar.`,
      });
      return;
    }

    // Compromisso e lançamento viram ficha para conferir, com ou sem IA: a IA só conversa, não salva.
    const event = promptId || isSpendingText(said) ? null : parseEvent(said);
    if (event) {
      setEventDraft(event);
      return;
    }
    if (!promptId && isEntryWithoutAmount(said)) {
      missingAmountRef.current = said;
      push({ role: "assistant", text: "Quanto foi?" });
      return;
    }
    if (!promptId && isEntryText(said)) {
      const parsed = entryFromText(said, { cards, customCategories, categoryTree });
      const spoken = customCategories.some((cat) => cat.name === parsed.category);
      const known = parsed.kind === "bill" && !spoken ? lastCategoryFor(state.bills, parsed.creditor ?? parsed.description, categoryTree) : null;
      setImageName(null);
      setDebtDraft(null);
      setDraft({
        ...parsed,
        ...(known ?? {}),
        description: parsed.description || "Novo lançamento",
        creditor: parsed.creditor ?? parsed.description,
        dueDate: parsed.dueDate ?? todayISO(),
        // Sem data na frase, o gasto é de hoje.
        day: String(parsed.date ?? toISODay()).slice(0, 10),
        cardId: cards.find((card) => card.name === parsed.cardName)?.id ?? "",
      });
      push({ role: "assistant", text: "Entendi como lançamento. Confira a ficha abaixo e toque em Salvar: antes disso nada é lançado." });
      return;
    }

    setBusy(true);

    try {
      if (isAiEnabled) {
        const { text: answer, sources } = await askSecretary({
          history: messages.filter((message) => !message.isError),
          message: text,
          contextText: contextAsText(state, snapshot, buckets),
          localFallback: () => localAnswer({ promptId, message: text, snapshot, buckets, state }),
        });
        push({ role: "assistant", text: answer, sources });
      } else if (promptId) {
        push({
          role: "assistant",
          text: localAnswer({ promptId, message: text, snapshot, buckets, state }),
        });
      } else {
        push({ role: "assistant", text: localAnswer({ message: text, snapshot, buckets, state }) });
      }
    } catch (error) {
      push({ role: "assistant", text: error.message, isError: true });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    sendRef.current = send;
  });

  /* prompt vindo do painel — o Set do módulo impede o disparo duplo do StrictMode */
  useEffect(() => {
    if (!pendingAsk?.text || consumedAsks.has(pendingAsk.id)) return;
    consumedAsks.add(pendingAsk.id);
    sendRef.current(pendingAsk.text, pendingAsk.promptId ?? null).finally(() => onPendingConsumed?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAsk?.id]);

  /* câmera aberta a partir do atalho do painel */
  useEffect(() => {
    if (autoCamera && isAiEnabled) fileRef.current?.click();
  }, [autoCamera]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  const drafting = Boolean(draft);
  useEffect(() => {
    if (drafting) draftRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [drafting]);

  /* ---------------------------------------------------------------- foto */

  const processImageFile = async (picked) => {
    if (!picked) return;
    setImageName(picked.name);
    push({ role: "user", text: `📷 ${picked.name}` });
    setBusy(true);

    try {
      // PDF: lê a imagem da 1ª página; o código de barras do texto é exato e vale mais que o da foto.
      const pdf = isPdf(picked) ? await readPdf(picked) : null;
      const file = pdf?.file ?? picked;
      const parsed = await extractFromImage(file, { onWait: setWaiting });
      const known = (parsed.kind ?? "bill") === "bill" ? lastCategoryFor(state.bills, parsed.creditor, categoryTree) : null;
      setDraft({
        kind: parsed.kind ?? "bill",
        description: parsed.description ?? "",
        creditor: parsed.creditor ?? "",
        amount: Number(parsed.amount) || 0,
        dueDate: parsed.dueDate ?? todayISO(),
        category: known?.category ?? parsed.category ?? "Despesas Extras",
        subcategory: known?.subcategory ?? parsed.subcategory ?? "Outros",
        confidence: Number.isFinite(Number(parsed.confidence)) ? Number(parsed.confidence) : 0.5,
        notes: parsed.notes ?? "",
        barcode: pdf?.barcode || String(parsed.barcode ?? "").replace(/\D/g, ""),
        cardId: "",
      });
      push({
        role: "assistant",
        text: `Li o documento${Number(parsed.confidence) > 0 ? ` (confiança ${Math.round(Number(parsed.confidence) * 100)}%)` : ""}. ${known ? `Usei a categoria do último boleto deste fornecedor: ${known.category}. ` : ""}Confira os campos antes de salvar — OCR erra em valor e vencimento.`,
      });
    } catch (error) {
      push({ role: "assistant", text: error.message, isError: true });
    } finally {
      setBusy(false);
    }
  };

  const onPickImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    await processImageFile(file);
  };

  const onTakePhoto = async () => {
    if (!isAiEnabled) {
      push({ role: "assistant", text: "Para ler fotos eu preciso da chave da Gemini. Sem ela, digite ou fale o valor e o vencimento." });
      return;
    }
    const cap = window.Capacitor;
    if (!cap?.isNativePlatform?.()) {
      fileRef.current?.click();
      return;
    }
    try {
      const { Camera, CameraResultType, CameraSource } = await import("@capacitor/camera");
      const photo = await Camera.getPhoto({
        quality: 80,
        allowEditing: false,
        resultType: CameraResultType.Uri,
        source: CameraSource.Camera,
      });
      if (!photo.webPath) return;
      const response = await fetch(photo.webPath);
      const blob = await response.blob();
      const file = new File([blob], `boleto.${photo.format ?? "jpg"}`, { type: blob.type || "image/jpeg" });
      await processImageFile(file);
    } catch (error) {
      push({ role: "assistant", text: error?.message || "Não consegui capturar a foto." , isError: true });
    }
  };

  /* ------------------------------------------------------------ confirmação */

  const confirmDraft = () => {
    if (!draft || !draft.amount) return;

    if (draft.kind === "bill") {
      const input = {
        creditor: draft.creditor || draft.description || "Boleto",
        category: draft.category,
        subcategory: draft.subcategory,
        totalAmount: draft.amount,
        customCategoryId: customCategoryIdFor(customCategories, draft.category),
        dueDate: draft.dueDate || todayISO(),
        notes: draft.notes || "Lançado pelo Secretário",
        barcode: draft.barcode || "",
      };
      const dup = findDuplicateBill(state.bills, input);
      if (dup && !dup.bill.barcode && input.barcode && barcodeIsValid(input.barcode)) {
        // Parcela ou conta lançada sem código: a foto completa o cadastro em vez de repetir.
        actions.updateBill(dup.bill.id, { barcode: input.barcode });
        push({ role: "assistant", text: `${dup.bill.creditor}, ${brl(dup.bill.totalAmount)}, já estava cadastrado. Guardei o código de barras nele.` });
        setDraft(null);
        setImageName(null);
        return;
      }
      if (dup) {
        push({ role: "assistant", text: `${duplicateMessage(dup)} Não cadastrei de novo.`, isError: true });
        setDraft(null);
        setImageName(null);
        return;
      }
      const parts = installmentBills(input, resolveDates(draft.installments ?? ONE_INSTALLMENT, input.dueDate));
      actions.addBills(parts);
      const when = input.dueDate.split("-").reverse().join("/");
      push({
        role: "assistant",
        text: `Boleto salvo: ${input.creditor}, ${brl(draft.amount)}${parts.length > 1 ? `, em ${parts.length} parcelas; a primeira vence em ${when}` : `, vence em ${when}`}. O alarme já está armado.`,
      });
    } else {
      const expense = {
        description: draft.description || "Lançamento",
        amount: draft.amount,
        category: draft.category,
        subcategory: draft.subcategory,
        cardId: draft.cardId || null,
        cardName: cards.find((card) => card.id === draft.cardId)?.name ?? null,
        // Data trocada na ficha (ou dita na frase) vale; hoje fica com a hora de agora.
        date: draft.day && draft.day !== toISODay() ? `${draft.day}T12:00:00` : draft.date,
      };
      // Foto lida duas vezes (mesmo comprovante/nota): não lança o gasto de novo.
      const repeated = imageName && draft.date ? findDuplicateExpense(state.expenses, expense) : null;
      if (repeated) {
        push({
          role: "assistant",
          text: `Este gasto já está lançado: ${repeated.description}, ${brl(repeated.amount)} em ${String(repeated.date).slice(0, 10).split("-").reverse().join("/")}. Não lancei de novo.`,
          isError: true,
        });
        setDraft(null);
        setImageName(null);
        return;
      }
      actions.addExpense(expense);
      push({ role: "assistant", text: `Gasto salvo: ${draft.description}, ${brl(draft.amount)} em ${draft.category}.` });
    }
    setDraft(null);
    setImageName(null);
  };

  /** Salva a dívida em Me devem / Eu pago (cria a categoria padrão se faltar). */
  const confirmDebt = () => {
    if (!debtDraft || !(debtDraft.amount > 0) || !debtDraft.creditor.trim()) return;
    const receiving = debtDraft.direction === "receive";
    const input = {
      creditor: debtDraft.creditor.trim(),
      totalAmount: debtDraft.amount,
      dueDate: debtDraft.dueDate || toISODay(),
      notes: debtDraft.notes ? `${debtDraft.notes} · lançado pelo Secretário` : "Lançado pelo Secretário",
    };
    const dup = findDuplicateBill(receiving ? state.receivables : state.bills, input);
    if (dup) {
      push({ role: "assistant", text: `${duplicateMessage(dup).replace("Já existe um boleto igual", "Já existe um lançamento igual")} Não lancei de novo.`, isError: true });
      setDebtDraft(null);
      return;
    }
    actions.addDebt(debtDraft.direction, input, debtDraft.categoryId || null);
    const where = customCategories.find((cat) => cat.id === debtDraft.categoryId)?.name ?? debtCategoryFor(customCategories, debtDraft.direction, input.creditor)?.name ?? (receiving ? "Me devem" : "Eu devo");
    push({
      role: "assistant",
      text: `Salvo em ${where}: ${input.creditor}, ${brl(input.totalAmount)}${receiving ? " para receber" : " para pagar"}. Fica em Financeiro › ${receiving ? "Me devem" : "Eu pago"}.`,
    });
    setDebtDraft(null);
  };

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-primary text-white">
            <Bot className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-bold text-primary-dark">Secretário IA</p>
            <p className="text-xs text-slate-500">
              {providerLabel()}
            </p>
          </div>
        </div>
        <Badge tone={isAiEnabled ? "success" : "warn"}>
          {isAiEnabled ? <Sparkles className="size-3" /> : <WifiOff className="size-3" />}
          {isAiEnabled ? "online" : "offline"}
        </Badge>
      </Card>

      <div className="space-y-3">
        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {messages.length <= 1 ? <TodayCards /> : null}

        {messages.length <= 1 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {manifesto.aiAdvisorPrompts.map((prompt) => (
              <button
                key={prompt.id}
                type="button"
                onClick={() => send(prompt.prompt, prompt.id)}
                className="rounded-3xl bg-white p-3 text-left text-xs font-semibold text-primary-dark ring-1 ring-primary/5 transition hover:ring-primary/20"
              >
                <span className="mb-1 block text-xs font-semibold text-primary-bright">{prompt.badge}</span>
                {prompt.title}
              </button>
            ))}
          </div>
        ) : null}

        {busy ? (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="size-4 animate-spin" />{" "}
            {waiting ? `A IA gratuita pediu uma pausa. Tento de novo sozinho em ${waiting} segundos, pode esperar aqui.` : "pensando…"}
          </div>
        ) : null}
        {/* margem de rolagem: a última mensagem para acima do campo de texto e da barra de abas */}
        <div ref={bottomRef} className="scroll-mb-56" />
      </div>

      <div ref={draftRef} className="scroll-mt-20" />
      {draft ? (
        <DraftCard
          draft={draft}
          cards={cards}
          categoryTree={categoryTree}
          imageName={imageName}
          onChange={setDraft}
          onConfirm={confirmDraft}
          onDiscard={() => {
            setDraft(null);
            setImageName(null);
          }}
        />
      ) : null}

      {debtDraft ? (
        <DebtCard
          draft={debtDraft}
          customCategories={customCategories}
          onChange={setDebtDraft}
          onConfirm={confirmDebt}
          onDiscard={() => setDebtDraft(null)}
        />
      ) : null}

      {eventDraft ? (
        <EventModal
          initial={eventDraft}
          onClose={() => setEventDraft(null)}
          onSaved={(saved) =>
            push({ role: "assistant", text: `Compromisso salvo: ${saved.title}, ${saved.date.split("-").reverse().join("/")}${saved.time ? ` às ${saved.time}` : ""}. Aviso 3 dias antes, 1 dia antes e no dia.` })
          }
        />
      ) : null}

      {/* Com a ficha aberta o campo de texto sai do caminho. */}
      <div className={draft || debtDraft ? "hidden" : "sticky bottom-28 z-10 rounded-[1.75rem] bg-white p-1.5 shadow-[0_10px_40px_-24px_rgba(15,23,42,0.6)] ring-1 ring-primary/10"}>
        {speech.error ? <p className="px-2 pb-1 text-xs text-red-600">{speech.error}</p> : null}
        <div className="flex items-end gap-1">
          <IconButton
            label={speech.listening ? "Parar de ouvir" : "Falar gasto"}
            onClick={speech.listening ? speech.stop : speech.start}
            disabled={!speech.supported}
            className={speech.listening ? "animate-pulse bg-red-100 text-red-600" : undefined}
            title={speech.supported ? "Falar" : "Reconhecimento de voz indisponível neste navegador"}
          >
            <Mic className="size-5" />
          </IconButton>

          <IconButton
            label="Fotografar boleto"
            onClick={() => onTakePhoto()}
          >
            <Camera className="size-5" />
          </IconButton>

          {isAiEnabled ? (
            <IconButton label="Escolher print, foto ou PDF" onClick={() => galleryRef.current?.click()}>
              <Images className="size-5" />
            </IconButton>
          ) : null}

          <input ref={fileRef} type="file" accept="image/*" capture={IS_IOS ? undefined : "environment"} className="hidden" onChange={onPickImage} />
          <input ref={galleryRef} type="file" accept={IMAGE_OR_PDF} className="hidden" onChange={onPickImage} />

          <Textarea
            rows={1}
            value={input}
            placeholder="Fale ou digite…"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send(input);
              }
            }}
            className="max-h-28 min-h-11! flex-1 resize-none! border-0 px-1! py-2.5 focus:ring-0 placeholder:whitespace-nowrap"
          />

          <Button onClick={() => send(input)} disabled={!input.trim() || busy} className="size-11 rounded-full p-0" aria-label="Enviar">
            <ArrowUp className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Abertura da conversa: o que está atrasado, vence hoje ou nos próximos dias,
 * com o código de barras / chave Pix para copiar e a baixa com comprovante.
 */
function TodayCards() {
  const { bills, people } = useFinance();
  const [paying, setPaying] = useState(null);
  const [copied, setCopied] = useState(null);
  const items = agendaItems(bills).filter((item) => item.tone).slice(0, 4);
  if (!items.length) return null;

  const copy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* sem área de transferência */
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex justify-start">
        <div className="max-w-[88%] rounded-3xl rounded-tl-lg bg-white px-4 py-3 text-sm text-slate-700 ring-1 ring-primary/5">
          {items.length === 1 ? "Tem 1 conta pedindo atenção:" : `Tem ${items.length} contas pedindo atenção:`}
        </div>
      </div>
      {items.map(({ bill, tone, remaining, days }) => {
        const person = bill.payeeId ? people.find((p) => p.id === bill.payeeId) : null;
        const isPix = Boolean(person) && (!bill.paymentMethod || bill.paymentMethod === "pix");
        const code = cleanBarcode(bill.barcode);
        const overdue = tone === "overdue";
        return (
          <div
            key={bill.id}
            className={`max-w-[92%] rounded-3xl p-3.5 ${overdue ? "bg-red-50 ring-2 ring-red-300" : "bg-white ring-1 ring-red-200"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className={`truncate text-sm font-bold ${overdue ? "text-red-800" : "text-primary-dark"}`}>
                  {isPix ? `Pix ${bill.creditor}` : bill.creditor}
                </p>
                <p className={`text-xs font-semibold ${overdue ? "text-red-700" : "text-red-600"}`}>
                  {overdue ? `atrasada há ${Math.abs(days)} dia(s)` : days === 0 ? "vence hoje" : `vence em ${days} dia(s)`}
                </p>
              </div>
              <Money value={remaining} className={`shrink-0 text-sm font-extrabold ${overdue ? "text-red-800" : "text-primary-dark"}`} />
            </div>
            {isPix && person?.pixKey ? <p className="mt-1 truncate text-xs text-slate-500">chave {person.pixKey}</p> : null}
            {!isPix && code ? <p className="mt-1 truncate font-mono text-xs text-slate-500">{code}</p> : null}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {isPix && person?.pixKey ? (
                <Button size="sm" variant="secondary" onClick={() => copy(bill.id, person.pixKey)}>
                  {copied === bill.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === bill.id ? "Copiada" : "Copiar chave"}
                </Button>
              ) : null}
              {!isPix && code ? (
                <Button size="sm" variant="secondary" onClick={() => copy(bill.id, code)}>
                  {copied === bill.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === bill.id ? "Copiado" : "Copiar código"}
                </Button>
              ) : null}
              <Button size="sm" variant={overdue ? "danger" : "primary"} onClick={() => setPaying(bill)}>
                <Check className="size-3.5" /> {isPix ? "Já paguei" : "Dar baixa"}
              </Button>
            </div>
          </div>
        );
      })}
      <PaymentModal key={paying?.id ?? "none"} bill={paying} title={paying ? `Baixa: ${paying.creditor}` : undefined} onClose={() => setPaying(null)} />
    </div>
  );
}

function MessageBubble({ message }) {
  const isUser = message.role === "user";
  return (
    <div className={`flex gap-2 ${isUser ? "flex-row-reverse" : ""}`}>
      <span
        className={`mt-1 grid size-8 shrink-0 place-items-center rounded-xl ${
          isUser ? "bg-slate-200 text-slate-600" : "bg-primary text-white"
        }`}
      >
        {isUser ? <User className="size-4" /> : <Bot className="size-4" />}
      </span>
      <div
        className={`max-w-[85%] min-w-0 rounded-3xl px-4 py-3 text-sm leading-relaxed break-words ${isUser ? "whitespace-pre-line" : ""} ${
          isUser
            ? "rounded-tr-md bg-primary text-white"
            : message.isError
              ? "rounded-tl-md bg-red-50 text-red-700 ring-1 ring-red-100"
              : "rounded-tl-md bg-white text-ink ring-1 ring-primary/5"
        }`}
      >
        {isUser ? message.text : <RichText text={message.text} />}
        {message.sources?.length ? (
          <div className="mt-2 space-y-1 border-t border-primary/10 pt-2">
            <p className="text-xs font-semibold text-slate-500">Fontes</p>
            {message.sources.filter((source) => /^https?:\/\//i.test(String(source?.uri ?? ""))).slice(0, 3).map((source) => (
              <a
                key={source.uri}
                href={source.uri}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs text-primary-bright hover:underline"
              >
                <ExternalLink className="size-3" /> {source.title || source.uri}
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Inline do miniMarkdown → elementos React (sem HTML cru). */
function Inline({ parts }) {
  return parts.map((part, index) => {
    if (part.type === "bold") return <strong key={index} className="font-semibold">{part.text}</strong>;
    if (part.type === "italic") return <em key={index}>{part.text}</em>;
    if (part.type === "code") {
      return (
        <code key={index} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em]">
          {part.text}
        </code>
      );
    }
    return <span key={index}>{part.text}</span>;
  });
}

/** Resposta da IA com negrito, listas e títulos. */
function RichText({ text }) {
  const blocks = parseMarkdown(text);
  return (
    <div className="space-y-2">
      {blocks.map((block, index) => {
        if (block.type === "heading") {
          return (
            <p key={index} className="font-bold text-primary-dark">
              <Inline parts={block.inline} />
            </p>
          );
        }
        if (block.type === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List
              key={index}
              start={block.ordered ? block.start : undefined}
              className={`space-y-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"} marker:text-primary/50`}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline parts={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <p key={index}>
            {block.lines.map((line, lineIndex) => (
              <span key={lineIndex}>
                {lineIndex ? <br /> : null}
                <Inline parts={line} />
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function DraftCard({ draft, cards, categoryTree, imageName, onChange, onConfirm, onDiscard }) {
  const update = (patch) => onChange({ ...draft, ...patch });
  const subcategoryOptions = categoryTree[draft.category] ?? [];

  return (
    <Card className="border-2 border-dashed border-primary/20 bg-white">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-bold text-primary-dark">Confirmar lançamento</p>
        {draft.confidence != null ? (
          <Badge tone={draft.confidence >= 0.7 ? "success" : "warn"}>
            {Math.round(draft.confidence * 100)}% confiança
          </Badge>
        ) : null}
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-slate-50 p-1">
        {[
          { value: "expense", label: "Gasto no cartão" },
          { value: "bill", label: "Boleto a pagar" },
        ].map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => update({ kind: option.value })}
            className={`rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
              draft.kind === option.value ? "bg-white text-primary shadow-sm" : "text-slate-500"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={draft.kind === "bill" ? "Beneficiário" : "Descrição"}>
          <Input
            value={draft.kind === "bill" ? draft.creditor ?? "" : draft.description ?? ""}
            onChange={(event) =>
              update(draft.kind === "bill" ? { creditor: event.target.value } : { description: event.target.value })
            }
          />
        </Field>

        <Field label="Valor (R$)">
          <MoneyInput
            value={draft.amountText ?? moneyText(draft.amount)}
            onChange={(amountText) => update({ amountText, amount: parseMoney(amountText) ?? 0 })}
          />
        </Field>

        <Field label="Categoria">
          <Select
            value={draft.category}
            onChange={(event) => {
              const category = event.target.value;
              update({
                category,
                subcategory: categoryTree[category]?.[0] ?? "Outros",
              });
            }}
          >
            {Object.keys(categoryTree).map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
        </Field>

        <Field label="Subcategoria">
          <Select value={draft.subcategory} onChange={(event) => update({ subcategory: event.target.value })}>
            {(subcategoryOptions.length ? subcategoryOptions : ["Outros"]).map((subcategory) => (
              <option key={subcategory}>{subcategory}</option>
            ))}
          </Select>
        </Field>

        {draft.kind === "bill" ? (
          <Field label="Vencimento">
            <Input type="date" value={draft.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
          </Field>
        ) : (
          <>
            <Field label="Cartão">
              <Select value={draft.cardId ?? ""} onChange={(event) => update({ cardId: event.target.value })}>
                <option value="">Sem cartão (dinheiro/pix)</option>
                {cards.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Data do gasto" hint="Sem data na frase, fica hoje.">
              <Input type="date" value={draft.day ?? toISODay()} max={toISODay()} onChange={(event) => update({ day: event.target.value })} />
            </Field>
          </>
        )}
      </div>

      {draft.kind === "bill" ? (
        <InstallmentsField
          className="mt-2"
          value={draft.installments ?? ONE_INSTALLMENT}
          firstDate={draft.dueDate}
          onChange={(installments) => update({ installments })}
        />
      ) : null}
      {draft.kind === "bill" && draft.barcode && !barcodeIsValid(draft.barcode) ? (
        <p className="mt-2 rounded-xl bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-800">
          O código de barras saiu com erro na leitura. Confira ou cole o código certo antes de pagar.
        </p>
      ) : null}
      {draft.notes ? <p className="text-xs text-slate-500">Observação do OCR: {draft.notes}</p> : null}
      {imageName ? <p className="text-xs text-slate-500">Arquivo: {imageName}</p> : null}

      <div className="mt-3 flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onDiscard}>
          <Trash2 className="size-4" /> Descartar
        </Button>
        <Button size="sm" onClick={onConfirm} disabled={!draft.amount}>
          <Check className="size-4" /> Salvar <Money value={draft.amount} className="font-bold" />
        </Button>
      </div>
    </Card>
  );
}

/** Ficha da dívida dita ao Secretário: Me devem ou Eu pago, pessoa, valor e data. */
function DebtCard({ draft, customCategories, onChange, onConfirm, onDiscard }) {
  const update = (patch) => onChange({ ...draft, ...patch });
  const options = customCategories.filter((cat) => cat.direction === draft.direction);
  const receiving = draft.direction === "receive";
  return (
    <Card className="border-2 border-dashed border-primary/20 bg-white">
      <p className="mb-3 text-sm font-bold text-primary-dark">Confirmar {receiving ? "valor a receber" : "conta a pagar"}</p>
      <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-slate-50 p-1">
        {Object.entries(DIRECTIONS).map(([id, info]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              const next = customCategories.find((cat) => cat.direction === id && cat.id === draft.categoryId);
              update({ direction: id, categoryId: next ? next.id : debtCategoryFor(customCategories, id, draft.creditor)?.id ?? "" });
            }}
            className={`rounded-xl px-2 py-1.5 text-xs font-semibold transition ${draft.direction === id ? "bg-white text-primary shadow-sm" : "text-slate-500"}`}
          >
            {info.label}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={receiving ? "Quem me deve" : "Para quem eu devo"}>
          <Input value={draft.creditor} onChange={(event) => update({ creditor: event.target.value })} />
        </Field>
        <Field label="Valor (R$)">
          <MoneyInput
            value={draft.amountText ?? moneyText(draft.amount)}
            onChange={(amountText) => update({ amountText, amount: parseMoney(amountText) ?? 0 })}
          />
        </Field>
        <Field label={receiving ? "Receber até" : "Pagar até"} hint="Sem data na frase, fica hoje.">
          <Input type="date" value={draft.dueDate} onChange={(event) => update({ dueDate: event.target.value })} />
        </Field>
        <Field label="Categoria">
          <Select value={draft.categoryId} onChange={(event) => update({ categoryId: event.target.value })}>
            {options.length ? null : <option value="">{receiving ? "Me devem (nova)" : "Eu devo (nova)"}</option>}
            {options.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
            {options.length ? <option value="">{receiving ? "Me devem (padrão)" : "Eu devo (padrão)"}</option> : null}
          </Select>
        </Field>
        <Field label="Do que é" className="sm:col-span-2">
          <Input value={draft.notes} placeholder="Opcional" onChange={(event) => update({ notes: event.target.value })} />
        </Field>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onDiscard}>
          <Trash2 className="size-4" /> Descartar
        </Button>
        <Button size="sm" onClick={onConfirm} disabled={!(draft.amount > 0) || !draft.creditor.trim()}>
          <Check className="size-4" /> Salvar <Money value={draft.amount} className="font-bold" />
        </Button>
      </div>
    </Card>
  );
}
