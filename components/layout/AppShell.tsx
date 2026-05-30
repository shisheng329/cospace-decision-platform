import Link from "next/link";
import { FolderOpen, HelpCircle, Home, LayoutTemplate, UserRound } from "lucide-react";
import type { ReactNode } from "react";

const navItems = [
  { href: "/", label: "Home", icon: Home },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/projects", label: "Projects", icon: FolderOpen },
  { href: "/docs", label: "Help", icon: HelpCircle }
];

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-3 font-bold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm text-white">CS</span>
            <span>CoSpace Decision Platform</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => (
              <Link key={item.href} href={item.href} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950">
                <item.icon size={16} />
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="rounded-full border border-slate-200 px-2.5 py-1">中文 / English</span>
            <span className="hidden items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 md:flex">
              <UserRound size={14} /> Guest Mode
            </span>
          </div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
