"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Locale, LocalizedText } from "@/domain/types";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (text: LocalizedText) => string;
};

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);
const storageKey = "cospace.locale";

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("zh");

  useEffect(() => {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === "zh" || stored === "en") {
      setLocaleState(stored);
    }
  }, []);

  const value = useMemo<LocaleContextValue>(() => {
    return {
      locale,
      setLocale: (nextLocale) => {
        setLocaleState(nextLocale);
        window.localStorage.setItem(storageKey, nextLocale);
      },
      t: (text) => text[locale]
    };
  }, [locale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useLocale must be used inside LocaleProvider");
  }
  return context;
}
