"use client";

import Link from "next/link";
import { Globe2, UserRound } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { LocaleProvider, useLocale } from "./LocaleProvider";

const navItems = [
  { href: "/", label: { zh: "首页", en: "Home" } },
  { href: "/projects", label: { zh: "项目", en: "Projects" } },
  { href: "/templates", label: { zh: "模板", en: "Templates" } },
  { href: "/docs", label: { zh: "帮助", en: "Help" } }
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
    <div className="min-h-screen bg-slate-50 text-slate-900 [--app-header-height:2.5rem]">
      <header className={`${pathname.endsWith("/studio") ? "lg:sticky" : "sticky"} top-0 z-30 border-b border-slate-200 bg-white md:h-[var(--app-header-height)]`}>
        <div className="page-wrap flex flex-wrap items-center justify-between gap-x-5 md:h-full md:flex-nowrap md:justify-start md:gap-x-10">
          <Link href="/" onClick={() => startNavigation("/")} aria-label="CoSpace Decision Platform" className="flex h-10 items-center gap-1.5 text-[19px] font-bold tracking-[-0.045em] text-slate-950 md:h-full">
            <svg aria-hidden="true" width="23" height="25" viewBox="0 0 32 34" fill="none">
              <path d="M16 0 31 8.5 24 12.5 16 8 8 12.5 1 8.5Z" fill="#2563eb" />
              <path d="M1 10.5 8 14.5V22L16 26.5V34L1 25.5Z" fill="#1e40af" />
              <path d="M18 25.5 31 18v7.5L18 33Z" fill="#2563eb" />
              <path d="M10 21 23 13.5 29.5 17.2 16.5 24.7Z" fill="#60a5fa" />
            </svg>
            CoSpace
          </Link>
          <nav aria-label={locale === "zh" ? "主导航" : "Main navigation"} className="order-last flex h-8 w-full items-stretch justify-between gap-4 md:order-none md:h-full md:w-auto md:gap-6">
            {navItems.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const pending = pendingHref === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => startNavigation(item.href)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-w-10 items-center justify-center border-b-2 text-[13px] transition-colors ${active || pending ? "border-blue-600 font-semibold text-blue-700" : "border-transparent font-medium text-slate-600 hover:border-slate-300 hover:text-slate-950"}`}
                >
                  {t(item.label)}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-4 text-[13px] text-slate-600">
            <button
              type="button"
              onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
              className="flex min-h-9 items-center gap-2 font-medium hover:text-blue-700"
            >
              <Globe2 size={16} />
              {ui("languageSwitch")}
            </button>
            <span className="hidden items-center gap-2 border-l border-slate-200 pl-4 sm:flex">
              <UserRound size={16} /> {ui("guestMode")}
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
