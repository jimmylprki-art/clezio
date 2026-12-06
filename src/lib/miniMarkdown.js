/**
 * Markdown mínimo para as respostas da IA no chat: parágrafos, listas
 * (com -, *, • ou 1.), títulos (#), **negrito**, *itálico* e `código`.
 *
 * Devolve uma árvore simples que o componente transforma em elementos React —
 * nunca HTML cru, então nada do que a IA escreve vira código na página.
 */

const BULLET = /^\s*(?:[-*•])\s+(.*)$/;
const ORDERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

/** Texto → [{type: "text"|"bold"|"italic"|"code", text}] */
export function parseInline(text) {
  const source = String(text ?? "");
  const out = [];
  const push = (type, value) => {
    if (!value) return;
    const last = out[out.length - 1];
    if (type === "text" && last?.type === "text") last.text += value;
    else out.push({ type, text: value });
  };

  let i = 0;
  while (i < source.length) {
    if (source[i] === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) {
        push("code", source.slice(i + 1, end));
        i = end + 1;
        continue;
      }
    }
    if (source.startsWith("**", i)) {
      const end = source.indexOf("**", i + 2);
      if (end > i + 2) {
        push("bold", source.slice(i + 2, end));
        i = end + 2;
        continue;
      }
    }
    // *itálico*: precisa de texto colado nos dois asteriscos ("2 * 3" não vale)
    if (source[i] === "*" && source[i + 1] && source[i + 1] !== " " && source[i + 1] !== "*") {
      const end = source.indexOf("*", i + 1);
      if (end > i + 1 && source[end - 1] !== " ") {
        push("italic", source.slice(i + 1, end));
        i = end + 1;
        continue;
      }
    }
    push("text", source[i]);
    i += 1;
  }
  return out;
}

/**
 * Texto → blocos:
 *   {type: "heading", inline}
 *   {type: "paragraph", lines: inline[]}
 *   {type: "list", ordered, start, items: inline[]}
 */
export function parseMarkdown(text) {
  const blocks = [];
  let paragraph = null;
  let list = null;

  const close = () => {
    paragraph = null;
    list = null;
  };

  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      close();
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      close();
      blocks.push({ type: "heading", inline: parseInline(heading[1]) });
      continue;
    }

    const bullet = line.match(BULLET);
    const ordered = bullet ? null : line.match(ORDERED);
    if (bullet || ordered) {
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        paragraph = null;
        list = { type: "list", ordered: isOrdered, start: isOrdered ? Number(ordered[1]) : 1, items: [] };
        blocks.push(list);
      }
      list.items.push(parseInline(bullet ? bullet[1] : ordered[2]));
      continue;
    }

    list = null;
    if (!paragraph) {
      paragraph = { type: "paragraph", lines: [] };
      blocks.push(paragraph);
    }
    paragraph.lines.push(parseInline(line.trim()));
  }
  return blocks;
}
