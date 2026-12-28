import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { HELP_TOPICS } from "../lib/helpTopics.js";
import { Modal } from "./ui/primitives.jsx";

/** Como usar: um vídeo curto, sem som, e o passo a passo escrito de cada função. */
export default function Help({ onClose }) {
  const [open, setOpen] = useState(null);
  return (
    <Modal open title="Como usar" description="Toque no que você quer fazer. Os vídeos são curtos e sem som, com dados de exemplo." onClose={onClose}>
      <ul className="space-y-2">
        {HELP_TOPICS.map((topic) => {
          const active = open === topic.id;
          return (
            <li key={topic.id} className="rounded-2xl bg-slate-50">
              <button
                type="button"
                aria-expanded={active}
                onClick={() => setOpen(active ? null : topic.id)}
                className="flex w-full items-center justify-between gap-3 p-3 text-left text-sm font-semibold text-primary-dark"
              >
                {topic.title}
                {active ? <ChevronUp className="size-4 shrink-0" /> : <ChevronDown className="size-4 shrink-0" />}
              </button>
              {active ? (
                <div className="space-y-3 px-3 pb-3">
                  {topic.video ? (
                    <video
                      key={topic.video}
                      className="mx-auto max-h-[55dvh] rounded-2xl ring-1 ring-primary/10"
                      src={`${import.meta.env.BASE_URL}ajuda/${topic.video}.mp4`}
                      controls
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  ) : null}
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
                    {topic.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
