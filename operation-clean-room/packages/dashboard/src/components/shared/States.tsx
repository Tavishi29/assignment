import type { ReactNode } from 'react';

interface StateBlockProps {
  title: string;
  description: string;
  children?: ReactNode;
}

export function LoadingBlock({ title, description }: StateBlockProps) {
  return (
    <div className="rounded-2xl border border-slate-800/80 bg-slate-900/80 p-8">
      <div className="h-4 w-24 animate-pulse rounded bg-slate-800" />
      <div className="mt-4 h-8 w-56 animate-pulse rounded bg-slate-800" />
      <p className="mt-4 max-w-xl text-sm text-slate-500">{description}</p>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-slate-800/60"
          />
        ))}
      </div>
      <span className="sr-only">{title}</span>
    </div>
  );
}

export function ErrorBlock({ title, description, children }: StateBlockProps) {
  return (
    <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-8">
      <h2 className="text-lg font-semibold text-red-200">{title}</h2>
      <p className="mt-2 text-sm text-red-100/80">{description}</p>
      {children}
    </div>
  );
}

export function SectionIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.32em] text-cyan-300/80">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-2xl font-semibold text-white">{title}</h2>
      <p className="mt-2 max-w-3xl text-sm text-slate-400">{description}</p>
    </div>
  );
}
