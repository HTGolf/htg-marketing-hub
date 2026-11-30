import { signIn } from "./actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-6">
      <div className="mb-8">
        <div className="mb-3 h-1 w-10 bg-brand" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">Harry Taylor Golf</p>
        <h1 className="mt-1 text-2xl font-bold">Marketing Hub</h1>
        <p className="mt-1 text-sm text-muted">Team access only.</p>
      </div>
      <form action={signIn} className="space-y-4">
        <div>
          <label htmlFor="email" className="label">
            Email
          </label>
          <input id="email" name="email" type="email" required autoComplete="email" className="field" />
        </div>
        <div>
          <label htmlFor="password" className="label">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="field"
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn-primary w-full">
          Sign in
        </button>
      </form>
    </main>
  );
}
