export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 lg:mb-10">
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
        <h1 className="page-title">{title}</h1>
        {description ? <p className="mt-3 text-[0.9375rem] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function SectionHeading({
  id,
  title,
  aside,
}: {
  id?: string;
  title: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-line pb-3">
      <h2 id={id} className="text-[0.8125rem] font-semibold tracking-[0.08em] text-ink uppercase">
        {title}
      </h2>
      {aside ? <div className="text-sm text-muted">{aside}</div> : null}
    </div>
  );
}

export function Banner({
  tone,
  children,
  role,
}: {
  tone: "error" | "warn" | "info" | "ok";
  children: React.ReactNode;
  role?: "alert" | "status";
}) {
  const cls = {
    error: "border-brand-line bg-brand-soft text-brand-strong",
    warn: "border-warn-line bg-warn-soft text-warn",
    info: "border-line bg-surface text-ink-2",
    ok: "border-ok-line bg-ok-soft text-ok",
  }[tone];
  return (
    <p role={role} className={`rounded-md border px-4 py-3 text-sm leading-relaxed ${cls}`}>
      {children}
    </p>
  );
}
