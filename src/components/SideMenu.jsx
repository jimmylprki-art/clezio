import { useEffect } from "react";
import {
  Barcode,
  CalendarDays,
  CalendarPlus,
  Camera,
  CircleHelp,
  CreditCard,
  FolderOpen,
  HandCoins,
  MessageCircle,
  Mic,
  Receipt,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useFinance } from "../state/financeContext.js";
import { IconButton } from "./ui/primitives.jsx";

/** Tudo o que o app faz, numa lista só. */
export default function SideMenu({ onClose, onNavigate, onEvent, onHelp, onPreferences }) {
  const { settings } = useFinance();
  const hidden = settings.hiddenParts ?? [];

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const go = (tab, options) => () => onNavigate(tab, options);
  const groups = [
    {
      title: "Adicionar",
      items: [
        { icon: Camera, label: "Foto do boleto", run: go("assistant", { openCamera: true }) },
        { icon: Barcode, label: "Boleto ou conta parcelada", run: go("bills", { openNew: true }) },
        { icon: Mic, label: "Falar ou digitar um gasto", run: go("assistant") },
        { icon: CalendarPlus, label: "Compromisso", run: onEvent },
        { icon: HandCoins, label: "Alguém me deve", part: "categories", run: go("categories") },
      ],
    },
    {
      title: "Ver",
      items: [
        { icon: CalendarDays, label: "Início e agenda", run: go("dashboard") },
        { icon: Receipt, label: "Boletos e baixas", run: go("bills") },
        { icon: Search, label: "Buscar boleto ou comprovante", run: go("bills", { focusSearch: true }) },
        { icon: CreditCard, label: "Cartões e fatura", part: "cards", run: go("cards") },
        { icon: FolderOpen, label: "Contas e categorias", part: "categories", run: go("categories") },
        { icon: Users, label: "Pix e equipe", part: "team", run: go("team") },
        { icon: MessageCircle, label: "Conversar com o Secretário", run: go("assistant") },
      ],
    },
    {
      title: "Ajustes",
      items: [
        { icon: CircleHelp, label: "Como usar (vídeos)", run: onHelp },
        { icon: Settings, label: "Nome, senha, letras e alarmes", run: onPreferences },
      ],
    },
  ];

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-primary-dark/50 backdrop-blur-sm" onClick={onClose} />
      <nav aria-label="Menu" className="absolute inset-y-0 left-0 w-[86%] max-w-xs overflow-y-auto bg-white p-4 pb-10 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-lg font-bold text-primary-dark">Menu</p>
          <IconButton label="Fechar menu" onClick={onClose}>
            <X className="size-5" />
          </IconButton>
        </div>
        {groups.map((group) => (
          <section key={group.title} className="mt-4">
            <p className="px-2 text-xs font-semibold text-slate-500">{group.title}</p>
            <ul className="mt-1">
              {group.items
                .filter((item) => !item.part || !hidden.includes(item.part))
                .map(({ icon: Icon, label, run }) => (
                  <li key={label}>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        run();
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left text-sm font-semibold text-primary-dark hover:bg-slate-50"
                    >
                      <Icon className="size-5 shrink-0 text-primary" aria-hidden /> {label}
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
