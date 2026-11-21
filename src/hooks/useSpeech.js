import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Reconhecimento de voz do navegador (Web Speech API, pt-BR).
 *
 * Não existe em todos os navegadores — Firefox e a maioria dos WebViews não
 * implementam. Por isso o hook expõe `supported` e a interface esconde o botão
 * em vez de oferecer um microfone que não faz nada.
 */
export function useSpeech({ onResult, lang = "pt-BR" } = {}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const callbackRef = useRef(onResult);

  useEffect(() => {
    callbackRef.current = onResult;
  }, [onResult]);

  const supported =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Este navegador não tem reconhecimento de voz. Digite o gasto.");
      return;
    }

    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let transcript = "";
      for (const result of event.results) transcript += result[0].transcript;
      callbackRef.current?.(transcript.trim());
    };
    recognition.onerror = (event) => {
      setError(
        event.error === "not-allowed"
          ? "Permissão de microfone negada."
          : `Não consegui ouvir (${event.error}).`,
      );
      setListening(false);
    };
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setError(null);
    try {
      recognition.start();
      setListening(true);
    } catch {
      setError("O microfone já está em uso por outro app.");
      setListening(false);
    }
  }, [lang]);

  useEffect(() => () => recognitionRef.current?.abort?.(), []);

  return { supported, listening, error, start, stop };
}
