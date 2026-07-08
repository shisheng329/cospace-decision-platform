"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Locale, LocalizedText } from "@/domain/types";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (text: LocalizedText) => string;
  ui: (key: UiTextKey) => string;
};

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);
const storageKey = "cospace.locale";

const uiText = {
  languageSwitch: { zh: "English", en: "??" },
  guestMode: { zh: "????", en: "Guest mode" },
  mock: { zh: "mock", en: "mock" },
  mockData: { zh: "Mock ??", en: "Mock data" },
  coDesignPhase: { zh: "??????", en: "Co-design phase" },
  all: { zh: "??", en: "All" },
  localProjects: { zh: "????", en: "Local projects" },
  builtInTemplates: { zh: "????", en: "Built-in templates" },
  public: { zh: "??", en: "Public" },
  draft: { zh: "??", en: "Draft" },
  openProject: { zh: "????", en: "Open project" },
  continueEditing: { zh: "????", en: "Continue editing" },
  duplicate: { zh: "??", en: "Duplicate" },
  export: { zh: "??", en: "Export" },
  delete: { zh: "??", en: "Delete" },
  save: { zh: "??", en: "Save" },
  saveLayout: { zh: "????", en: "Save layout" },
  share: { zh: "??", en: "Share" },
  copied: { zh: "???", en: "Copied" },
  resetLayout: { zh: "??????", en: "Reset layout" },
  select: { zh: "??", en: "Select" },
  rotateView: { zh: "????", en: "Rotate" },
  resetZoom: { zh: "????", en: "Reset" },
  scoreRules: { zh: "????", en: "Scoring rules" },
  simulationRules: { zh: "????", en: "Simulation rules" },
  gallery: { zh: "???", en: "Gallery" },
  members: { zh: "?????", en: "Members" },
  settings: { zh: "????", en: "Settings" },
  units: { zh: "????", en: "Space units" },
  unitBuilder: { zh: "???????", en: "Unit Builder" },
  help: { zh: "??????", en: "Help docs" },
  viewDetails: { zh: "????", en: "View details" },
  openStudio: { zh: "?? Studio", en: "Open Studio" },
  noLocalDesigns: { zh: "???????????? Studio?????????", en: "No local saved layouts yet. Open Studio, enter a nickname, and save." }
} satisfies Record<string, LocalizedText>;

type UiTextKey = keyof typeof uiText;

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
      t: (text) => text[locale],
      ui: (key) => uiText[key][locale]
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
