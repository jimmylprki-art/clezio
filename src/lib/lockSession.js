/**
 * Sessão desbloqueada: vale até fechar o app. Desbloqueia com a senha, ao ligar a
 * trava e ao entrar com e-mail e senha.
 */
const KEY = "clezio.unlocked";
const box = () => (typeof sessionStorage === "undefined" ? null : sessionStorage);
const listeners = new Set();
export const isUnlocked = () => box()?.getItem(KEY) === "1";
export function setUnlocked(value) {
  if (value) box()?.setItem(KEY, "1");
  else box()?.removeItem(KEY);
  listeners.forEach((listener) => listener());
}
export function onUnlockChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
