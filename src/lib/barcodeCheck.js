/**
 * Confere os dígitos verificadores de um boleto. Serve para saber se o código
 * lido na foto é confiável: um número a menos ou trocado reprova.
 */
import { cleanBarcode } from "./due.js";

function mod10(digits) {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const product = Number(digits[i]) * weight;
    sum += product > 9 ? product - 9 : product;
    weight = weight === 2 ? 1 : 2;
  }
  return (10 - (sum % 10)) % 10;
}

function rest11(digits) {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    sum += Number(digits[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  return sum % 11;
}

/** Boleto bancário: DV geral (5ª posição do código de 44). */
function bankDigit(code44) {
  const dv = 11 - rest11(code44.slice(0, 4) + code44.slice(5));
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

/** Contas de consumo e tributos: o 3º número diz se o DV é módulo 10 ou 11. */
function utilityDigit(digits, kind) {
  if (kind === "6" || kind === "7") return mod10(digits);
  const rest = rest11(digits);
  if (rest === 0 || rest === 1) return 0;
  return 11 - rest;
}

export function barcodeIsValid(value) {
  const d = cleanBarcode(value);
  if (d.length === 47) {
    const fields = [d.slice(0, 10), d.slice(10, 21), d.slice(21, 32)];
    if (fields.some((f) => mod10(f.slice(0, -1)) !== Number(f.at(-1)))) return false;
    const code44 = d.slice(0, 4) + d[32] + d.slice(33) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
    return bankDigit(code44) === Number(d[32]);
  }
  if (d.length === 48) {
    if (d[0] !== "8") return false;
    return [0, 12, 24, 36].every((i) => utilityDigit(d.slice(i, i + 11), d[2]) === Number(d[i + 11]));
  }
  if (d.length === 44) {
    if (d[0] === "8") return utilityDigit(d.slice(0, 3) + d.slice(4), d[2]) === Number(d[3]);
    return bankDigit(d) === Number(d[4]);
  }
  return false;
}
