/** Boleto ou comprovante em PDF: vira imagem da 1ª página e, se der, o código de barras exato do texto. */
import { barcodeIsValid } from "./barcodeCheck.js";

export const isPdf = (file) => file?.type === "application/pdf" || /\.pdf$/i.test(file?.name ?? "");
export const IMAGE_OR_PDF = "image/*,application/pdf";

/** Linha digitável escrita no texto: só vale se passar no dígito verificador. */
export function barcodeFromText(text) {
  const chunks = String(text ?? "").match(/\d[\d.\s-]{42,80}\d/g) ?? [];
  for (const chunk of chunks) {
    const digits = chunk.replace(/\D/g, "");
    for (const size of [47, 48]) {
      for (let i = 0; i + size <= digits.length; i += 1) {
        const code = digits.slice(i, i + size);
        if (barcodeIsValid(code)) return code;
      }
    }
  }
  return "";
}

async function openPdf(file) {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  try {
    return await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  } catch (error) {
    throw new Error(
      error?.name === "PasswordException"
        ? "Este PDF tem senha. Abra no celular, tire um print e mande o print."
        : "Não consegui abrir este PDF. Tire um print e mande o print.",
    );
  }
}

/** { file: JPEG da primeira página, barcode }. */
export async function readPdf(file, maxSide = 1800) {
  const doc = await openPdf(file);
  const page = await doc.getPage(1);
  const content = await page.getTextContent().catch(() => ({ items: [] }));
  const barcode = barcodeFromText(content.items.map((item) => item.str).join(" "));
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, maxSide / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport, background: "#fff" }).promise;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  await doc.loadingTask.destroy();
  if (!blob) throw new Error("Não consegui abrir este PDF. Tire um print e mande o print.");
  return { file: new File([blob], file.name.replace(/\.pdf$/i, "") + ".jpg", { type: "image/jpeg" }), barcode };
}
