import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-slate-200 bg-white ${className}`}>{children}</div>;
}

export function SectionTitle({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return (
    <div className="mb-6">
      {eyebrow && eyebrow !== title ? <div className="mb-2 text-xs font-medium text-slate-500">{eyebrow}</div> : null}
      <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-[28px] sm:leading-9">{title}</h1>
      {description ? <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{description}</p> : null}
    </div>
  );
}
