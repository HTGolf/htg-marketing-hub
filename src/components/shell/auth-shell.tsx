import { FRAMED_SCRIPT, FramedGuard } from "./framed-guard";
import { Wordmark } from "./wordmark";

/** Sign-in screens: a cinematic brand panel on desktop, the form in a lit panel beside it. */
export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen gap-4 p-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:p-5">
      <aside className="card bloom relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <span aria-hidden className="viewfinder inset-5" />
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-brand-wash blur-3xl"
        />
        <div className="relative">
          <Wordmark />
        </div>
        <figure className="relative max-w-xl">
          <p className="eyebrow flex items-center gap-2">
            <span aria-hidden className="h-2 w-2 rounded-full bg-brand-hi shadow-[0_0_10px_var(--brand-glow)]" />
            Studio
          </p>
          <blockquote className="mt-5 text-[3.25rem] leading-[1.02] font-[650] tracking-[-0.045em] text-balance text-fg">
            &ldquo;Nobody has the experience Harry does.&rdquo;
          </blockquote>
          <figcaption className="mt-6 text-[0.9375rem] text-fg-2">Premium. Authentic. Versatile.</figcaption>
        </figure>
        <p className="relative font-mono text-[0.75rem] tracking-[0.12em] text-muted uppercase">
          Private workspace · Team access only
        </p>
      </aside>
      <main className="flex flex-col px-2 py-6 sm:px-6 lg:px-10">
        <div className="lg:hidden">
          <Wordmark size="sm" />
        </div>
        <div className="mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-10">
          <h1 className="page-title">{title}</h1>
          {description ? <p className="mt-3 text-[0.9375rem] leading-relaxed text-muted">{description}</p> : null}
          <script dangerouslySetInnerHTML={{ __html: FRAMED_SCRIPT }} />
          <div className="card mt-8 p-5 sm:p-7">
            <FramedGuard>{children}</FramedGuard>
          </div>
        </div>
      </main>
    </div>
  );
}
