"use client";

import Link from "next/link";
import { FolderOpen, HelpCircle, Home, LayoutTemplate, UserRound } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { LocaleProvider, useLocale } from "./LocaleProvider";

const navItems = [
  { href: "/", label: { zh: "首页", en: "Home" }, icon: Home },
  { href: "/projects", label: { zh: "项目", en: "Projects" }, icon: FolderOpen },
  { href: "/templates", label: { zh: "模板", en: "Templates" }, icon: LayoutTemplate },
  { href: "/docs", label: { zh: "帮助", en: "Help" }, icon: HelpCircle }
];

function AppShellContent({ children }: { children: ReactNode }) {
  const { locale, setLocale, t, ui } = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string>();

  useEffect(() => {
    [...navItems.map((item) => item.href), "/projects/dtwin-student-community"].forEach((href) => {
      router.prefetch(href);
    });
  }, [router]);

  useEffect(() => {
    setPendingHref(undefined);
  }, [pathname]);

  function startNavigation(href: string) {
    setPendingHref(href === pathname ? undefined : href);
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
          <Link href="/" onClick={() => startNavigation("/")} className="flex items-center gap-3 font-bold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm text-white">CS</span>
            <span>CoSpace Decision Platform</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = pathname === item.href;
              const pending = pendingHref === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => startNavigation(item.href)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${active || pending ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`}
                >
                  <Icon size={16} />
                  {t(item.label)}
                </Link>
              );
            })}
          </nav>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
              className="rounded-full border border-slate-200 px-2.5 py-1 font-semibold hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
            >
              {ui("languageSwitch")}
            </button>
            <span className="hidden items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 md:flex">
              <UserRound size={14} /> {ui("guestMode")}
            </span>
          </div>
        </div>
        {pendingHref ? (
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-blue-100">
            <div className="h-full w-full origin-left animate-pulse bg-blue-600" />
          </div>
        ) : null}
      </header>
      <main>{children}</main>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider>
      <AppShellContent>{children}</AppShellContent>
    </LocaleProvider>
  );
}
