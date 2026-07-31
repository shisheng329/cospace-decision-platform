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
  languageSwitch: { zh: "English", en: "中文" },
  guestMode: { zh: "访客模式", en: "Guest mode" },
  mock: { zh: "mock", en: "mock" },
  mockData: { zh: "Mock 数据", en: "Mock data" },
  coDesignPhase: { zh: "方案共创阶段", en: "Co-design phase" },
  all: { zh: "全部", en: "All" },
  localProjects: { zh: "本地项目", en: "Local projects" },
  builtInTemplates: { zh: "内置模板", en: "Built-in templates" },
  public: { zh: "公开", en: "Public" },
  draft: { zh: "草稿", en: "Draft" },
  openProject: { zh: "打开项目", en: "Open project" },
  continueEditing: { zh: "继续编辑", en: "Continue editing" },
  duplicate: { zh: "复制", en: "Duplicate" },
  export: { zh: "导出", en: "Export" },
  delete: { zh: "删除", en: "Delete" },
  save: { zh: "保存", en: "Save" },
  saveLayout: { zh: "保存方案", en: "Save layout" },
  share: { zh: "分享", en: "Share" },
  copied: { zh: "已复制", en: "Copied" },
  resetLayout: { zh: "恢复默认布局", en: "Reset layout" },
  select: { zh: "选择", en: "Select" },
  rotateView: { zh: "旋转视图", en: "Rotate" },
  resetZoom: { zh: "重置缩放", en: "Reset" },
  scoreRules: { zh: "评分规则", en: "Scoring rules" },
  simulationRules: { zh: "模拟规则", en: "Simulation rules" },
  gallery: { zh: "方案库", en: "Gallery" },
  members: { zh: "成员与邀请", en: "Members" },
  settings: { zh: "项目设置", en: "Settings" },
  units: { zh: "空间单元", en: "Space units" },
  unitBuilder: { zh: "空间单元构建器", en: "Unit Builder" },
  help: { zh: "帮助文档", en: "Help docs" },
  viewDetails: { zh: "查看详情", en: "View details" },
  openStudio: { zh: "进入 Studio", en: "Open Studio" },
  noLocalDesigns: { zh: "还没有本地保存方案。进入 Studio，填写昵称后保存。", en: "No local saved layouts yet. Open Studio, enter a nickname, and save." }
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
      t: (text) => text[locale].trim() || text[locale === "zh" ? "en" : "zh"].trim(),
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
