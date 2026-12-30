/**
 * Comprovantes de pagamento: foto comprimida no aparelho e guardada no
 * servidor do Clézio (por conta). Na conta só fica o id do comprovante.
 */
import { idToken } from "./auth.js";

const BASE = String(import.meta.env.VITE_AI_PROXY_URL || "https://clezio-ia.jimmylprki.workers.dev").replace(/\/+$/, "");
const MAX_BYTES = 700_000;

/** Foto ou print → JPEG de até ~1600px e ~700 KB (data URL). */
export async function compressImage(file, { maxSide = 1600 } = {}) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("Escolha uma foto ou print do comprovante.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.8;
  let data = canvas.toDataURL("image/jpeg", quality);
  while (data.length > MAX_BYTES && quality > 0.35) {
    quality -= 0.15;
    data = canvas.toDataURL("image/jpeg", quality);
  }
  if (data.length > MAX_BYTES * 1.6) throw new Error("A foto ficou grande demais. Tente um print da tela do comprovante.");
  return data;
}

async function call(path, init = {}) {
  const token = await idToken();
  if (!token) throw new Error("Entre na sua conta para guardar o comprovante.");
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 404 && path === "/api/receipts" ? "Servidor de comprovantes ainda não publicado." : "Não consegui enviar o comprovante. Confira a internet e tente de novo.");
  return data;
}

/** meta: { kind: "payment" | "photo", creditor, amount, date, category, paidWith, direction, billId } */
export async function uploadReceipt(photo, meta = null) {
  return (await call("/api/receipts", { method: "POST", body: JSON.stringify({ photo, ...(meta ? { meta } : {}) }) })).id;
}

/** Todos os comprovantes guardados no servidor desta conta (sem as fotos). */
export async function listReceipts() {
  return (await call("/api/receipts")).items ?? [];
}

export async function getReceipt(id) {
  return (await call(`/api/receipts/${encodeURIComponent(id)}`)).photo;
}
