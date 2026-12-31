/**
 * Nota fiscal enviada pelo funcionário no link: chega como foto ou PDF e vira
 * comprovante guardado no servidor (como os outros), ligado ao pagamento.
 */
import { readPdf } from "./pdf.js";
import { compressImage, uploadReceipt } from "./receipts.js";

/** PDF vira imagem da 1ª página; foto passa como veio. */
export async function invoiceImage(dataUrl) {
  const text = String(dataUrl ?? "");
  if (!text.startsWith("data:application/pdf")) return text;
  const blob = await (await fetch(text)).blob();
  const file = new File([blob], "nota-fiscal.pdf", { type: "application/pdf" });
  return compressImage((await readPdf(file, 1600)).file);
}

/** Guarda a NF do link como comprovante e devolve o id. */
export async function storeLinkInvoice(dataUrl, bill) {
  const image = await invoiceImage(dataUrl);
  return uploadReceipt(image, {
    kind: "invoice",
    creditor: bill.creditor,
    category: bill.category,
    amount: bill.paidAmount || bill.totalAmount,
    billId: bill.id,
  });
}
