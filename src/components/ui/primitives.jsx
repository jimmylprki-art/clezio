import { maskMoney } from "../../lib/moneyMask.js";
import { useEffect } from "react";
import { X } from "lucide-react";
import { cx } from "../../lib/cx.js";
import { brl, brlCompact, clamp01, pct } from "../../lib/format.js";

/* --------------------------------------------------------------------- Card */

export function Card({ as: Tag = "section", className, children, ...rest }) {
  return (
    <Tag
      className={cx(
        "rounded-3xl bg-white p-4 ring-1 ring-primary/5 sm:p-5",
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function SectionHeading({ icon: Icon, title, action, hint }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-lg leading-snug font-bold text-primary-dark">
          {Icon ? <Icon className="size-4 shrink-0 text-primary-bright" aria-hidden /> : null}
          <span>{title}</span>
        </h2>
        {hint ? <p className="mt-0.5 text-xs text-slate-600">{hint}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * Cartão de destaque do topo de cada aba: mesmo tamanho, mesma tipografia e
 * mesmas peças em todas as telas (rótulo, valor, legenda, ação e números).
 */
export function Hero({ eyebrow, value, caption, action, stats, children }) {
  // O tamanho acompanha a largura do cartão (cqw): o valor cabe inteiro em qualquer
  // celular, com qualquer letra. De seis dígitos em diante, um degrau menor.
  const long = brl(value).length > 12;
  return (
    <section className="@container glow-hero rounded-3xl bg-gradient-to-br from-primary-dark to-primary p-5 text-white">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs font-medium text-white/80 first-letter:uppercase">{eyebrow}</p>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <Money
        value={value}
        className={cx(
          "mt-1 block leading-tight font-extrabold tracking-tight",
          long ? "text-[clamp(1.125rem,9.5cqw,2.25rem)]" : "text-[clamp(1.25rem,11.5cqw,2.25rem)]",
        )}
      />
      {caption ? <p className="mt-1 text-xs text-white/80">{caption}</p> : null}
      {/* Sem largura para lado a lado, os números viram lista: nome à esquerda, valor à direita. */}
      {stats?.length ? (
        <div className="@container mt-4">
          <div className={cx("grid gap-2", "grid-cols-1", stats.length === 3 ? "@min-[18.5rem]:grid-cols-3" : "@min-[18rem]:grid-cols-2")}>
            {stats.map((stat) => (
              <div key={stat.label} className={cx("flex min-w-0 items-center justify-between gap-1 rounded-2xl bg-white/10 px-3 py-2.5", stats.length === 3 ? "@min-[18.5rem]:flex-col @min-[18.5rem]:items-start @min-[18.5rem]:px-2 sm:px-3" : "@min-[18rem]:flex-col @min-[18rem]:items-start @min-[18rem]:px-2.5 sm:px-3")}>
                <p className="text-xs leading-tight text-white/80">{stat.label}</p>
                {stats.length === 3 ? (
                  <>
                    {/* Três blocos no celular: valor abreviado para caber inteiro. */}
                    <Money value={stat.value} compact className="text-sm font-bold sm:hidden" />
                    <Money value={stat.value} className="hidden text-base font-bold sm:block" />
                  </>
                ) : (
                  <Money value={stat.value} className="text-sm font-bold sm:text-base" />
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * 2 ou 4 opções: duas colunas. 3 ou 6: três colunas iguais, e só a coluna do nome
 * comprido cresce se faltar espaço. 5: três em cima e duas embaixo (sextos).
 * Tela muito estreita com letras maiores: sempre duas colunas.
 */
const wrapGrid = (count) =>
  count === 5
    ? "grid-cols-2 @min-[18rem]:grid-cols-6"
    : count % 3 === 0
      ? "grid-cols-2 @min-[16rem]:grid-cols-[repeat(3,minmax(max-content,1fr))]"
      : "grid-cols-2";
const wrapSpan = (count, index) =>
  cx(
    count % 2 === 1 && index === count - 1 && "col-span-2",
    count === 5 && (index > 2 ? "@min-[18rem]:col-span-3" : "@min-[18rem]:col-span-2"),
    count === 3 && "@min-[16rem]:col-span-1",
  );

/** `wrap`: distribui em até duas linhas (tudo à vista) em vez de rolar para o lado. */
export function Segmented({ options, value, onChange, wrap = false }) {
  return (
    <div className="@container rounded-2xl bg-white p-1 ring-1 ring-primary/5">
      <div className={cx("gap-1", wrap ? cx("grid", wrapGrid(options.length)) : "no-scrollbar flex overflow-x-auto rounded-xl")}>
        {options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={cx(
              "flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold whitespace-nowrap transition",
              wrap ? cx("min-w-0 px-1 tracking-tight", wrapSpan(options.length, index)) : "min-w-fit flex-1 px-2.5 sm:px-3",
              value === option.id ? "bg-primary text-white" : "text-slate-500 hover:text-primary",
            )}
          >
            {option.label}
            {option.count !== undefined ? <span className="text-xs opacity-70">{option.count}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ botões */

const BUTTON_STYLES = {
  primary: "bg-primary-bright text-white hover:bg-primary shadow-sm",
  secondary: "bg-white text-primary ring-1 ring-primary/15 hover:bg-primary/5",
  subtle: "bg-primary/5 text-primary hover:bg-primary/10",
  ghost: "text-slate-500 hover:bg-primary/5 hover:text-primary",
  danger: "bg-red-600 text-white hover:bg-red-700",
  success: "bg-emerald-600 text-white hover:bg-emerald-700",
};

const BUTTON_SIZES = {
  sm: "h-9 px-3 text-xs",
  md: "h-11 px-4 text-sm",
  lg: "h-12 px-5 text-base",
};

export function Button({ variant = "primary", size = "md", className, type = "button", children, ...rest }) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-2xl font-semibold whitespace-nowrap transition disabled:pointer-events-none disabled:opacity-50",
        BUTTON_STYLES[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-10 items-center justify-center rounded-2xl text-slate-500 transition hover:bg-primary/5 hover:text-primary",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------- dados */

export function Badge({ tone = "neutral", className, children }) {
  const tones = {
    neutral: "bg-slate-100 text-slate-600",
    primary: "bg-primary/10 text-primary",
    sky: "bg-sky-100 text-sky-700",
    success: "bg-emerald-100 text-emerald-700",
    warn: "bg-amber-100 text-amber-700",
    danger: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function ProgressBar({ value, color = "#2563eb", className, label }) {
  const ratio = clamp01(value);
  return (
    <div
      className={cx("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)}
      role="progressbar"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${ratio * 100}%`, backgroundColor: color }}
      />
    </div>
  );
}

/** Valor monetário: a classe `amount` é o que o modo privacidade desfoca. */
export function Money({ value, className, compact = false }) {
  return (
    <span className={cx("amount tabular whitespace-nowrap", className)}>
      {compact ? brlCompact(value) : brl(value)}
    </span>
  );
}

/** Barra com meta: mostra o executado e o alvo do 50/30/20. */
export function TargetBar({ amount, target, color }) {
  const ratio = target > 0 ? amount / target : 0;
  const over = ratio > 1;
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${Math.min(100, ratio * 100)}%`, backgroundColor: over ? "#dc2626" : color }}
      />
      <span
        className="absolute top-0 h-full w-0.5 bg-primary-dark/40"
        style={{ left: "100%" }}
        aria-hidden
      />
      <span className="sr-only">{pct(ratio)} da meta</span>
    </div>
  );
}

/* ------------------------------------------------------------------ inputs */

export function Field({ label, hint, htmlFor, children, className }) {
  return (
    <label htmlFor={htmlFor} className={cx("block", className)}>
      <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

const CONTROL =
  "w-full rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-base text-ink outline-none transition focus:border-primary-bright focus:ring-4 focus:ring-primary-bright/10";

export function Input({ className, ...rest }) {
  return <input className={cx(CONTROL, className)} {...rest} />;
}

/** Valor em R$: só números, os dois últimos são centavos (ver lib/moneyMask.js). */
export function MoneyInput({ value, onChange, placeholder = "0,00", ...rest }) {
  return (
    <Input
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(maskMoney(event.target.value))}
      {...rest}
    />
  );
}

export function Select({ className, children, ...rest }) {
  return (
    <select className={cx(CONTROL, "appearance-none pr-8", className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }) {
  return <textarea className={cx(CONTROL, "min-h-20 resize-y", className)} {...rest} />;
}

/* ------------------------------------------------------------------- modal */

export function Modal({ open, title, description, onClose, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 m-0! flex items-end justify-center p-0 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Fechar"
        className="absolute inset-0 bg-primary-dark/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 max-h-[92%] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-primary-dark">{title}</h3>
            {description ? <p className="mt-1 text-xs text-slate-500">{description}</p> : null}
          </div>
          <IconButton label="Fechar" onClick={onClose} className="shrink-0">
            <X className="size-5" />
          </IconButton>
        </div>
        <div className="space-y-4">{children}</div>
        {footer ? <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- estado vazio */

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/15 bg-white/60 px-4 py-8 text-center">
      {Icon ? <Icon className="size-6 text-primary/40" aria-hidden /> : null}
      <p className="text-base font-semibold text-primary-dark">{title}</p>
      {description ? <p className="max-w-xs text-xs text-slate-500">{description}</p> : null}
      {action}
    </div>
  );
}
