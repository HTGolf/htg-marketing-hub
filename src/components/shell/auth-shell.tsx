import { Wordmark } from "./wordmark";

/** Split layout for sign-in screens: a dark brand panel on desktop, the form on the right. */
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
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-night p-12 text-night-fg lg:flex">
        <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-brand" />
        <Wordmark tone="dark" />
        <figure className="max-w-lg">
          <blockquote className="font-serif text-[2.5rem] leading-[1.12] font-normal tracking-[-0.01em] italic">
            &ldquo;Nobody has the experience Harry does.&rdquo;
          </blockquote>
          <figcaption className="mt-6 text-sm text-night-muted">Premium. Authentic. Versatile.</figcaption>
        </figure>
        <p className="text-[0.75rem] tracking-[0.14em] text-night-muted uppercase">Private workspace · Team access only</p>
      </aside>
      <main className="flex flex-col px-6 py-10 sm:px-10">
        <div className="lg:hidden">
          <Wordmark />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="page-title">{title}</h1>
          {description ? <p className="mt-3 text-[0.9375rem] text-muted">{description}</p> : null}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
