import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { setPassword } from "./actions";

export default async function SetPasswordPage({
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
        <h1 className="mt-1 text-2xl font-bold">Set your password</h1>
        <p className="mt-1 text-sm text-muted">Choose a password of at least {MIN_PASSWORD_LENGTH} characters.</p>
      </div>
      <form action={setPassword} className="space-y-4">
        <div>
          <label htmlFor="password" className="label">
            New password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            autoComplete="new-password"
            className="field"
          />
        </div>
        <div>
          <label htmlFor="confirm" className="label">
            Confirm password
          </label>
          <input
            id="confirm"
            name="confirm"
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            autoComplete="new-password"
            className="field"
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-strong">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn-primary w-full">
          Save password
        </button>
      </form>
    </main>
  );
}
