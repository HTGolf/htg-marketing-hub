import { AlertIcon, CheckIcon, InfoIcon } from "./icons";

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
    <header className="mb-7 flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between lg:mb-9">
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h1 className="page-title">{title}</h1>
        {description ? <p className="mt-3 text-[0.9375rem] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </header>
  );
}

/** Small uppercase section label, outside the panels it introduces. */
export function SectionHeading({
  id,
  title,
  aside,
  badge,
}: {
  id?: string;
  title: React.ReactNode;
  aside?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex min-h-7 items-center justify-between gap-4 px-0.5">
      <h2 id={id} className="flex items-center gap-2.5 text-[0.8125rem] font-semibold tracking-[0.12em] text-fg-2 uppercase">
        {badge}
        {title}
      </h2>
      {aside ? <div className="text-[0.8125rem] text-muted">{aside}</div> : null}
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
    error: "border-bad-line bg-bad-wash text-fg",
    warn: "border-warn-line bg-warn-wash text-fg",
    info: "border-line-strong bg-panel text-fg-2",
    ok: "border-good-line bg-good-wash text-fg",
  }[tone];
  const icon = {
    error: <AlertIcon size={17} className="text-bad" />,
    warn: <AlertIcon size={17} className="text-warn" />,
    info: <InfoIcon size={17} className="text-muted" />,
    ok: <CheckIcon size={17} strokeWidth={2.2} className="text-good" />,
  }[tone];
  return (
    <p role={role} className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${cls}`}>
      <span aria-hidden className="mt-0.5 shrink-0">
        {icon}
      </span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}
