/** Junta classes condicionais: cx("a", false, "b") -> "a b". */
export const cx = (...parts) => parts.flat().filter(Boolean).join(" ");
