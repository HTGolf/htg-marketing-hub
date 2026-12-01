import { AuthShell } from "@/components/shell/auth-shell";
import { Banner } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { AuthHashHandler } from "./auth-hash-handler";
import { requestReset, signIn } from "./actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string; next?: string }>;
}) {
  const { error: rawError, reset, next } = await searchParams;
  const error =
    rawError === "link" ? "That link has expired or was already used. Ask for a new one." : rawError;
  return (
    <AuthShell title="Sign in" description="The Harry Taylor Golf marketing team's workspace.">
      <AuthHashHandler />
      <form action={signIn} className="space-y-5">
        {next ? <input type="hidden" name="next" value={next} /> : null}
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
          <Banner tone="error" role="alert">
            {error}
          </Banner>
        ) : null}
        <SubmitButton className="btn-primary w-full" pendingText="Signing in…">
          Sign in
        </SubmitButton>
      </form>

      {reset === "sent" ? (
        <div className="mt-6">
          <Banner tone="ok" role="status">
            If that email belongs to a team member, a reset link is on its way.
          </Banner>
        </div>
      ) : null}

      <details className="group mt-8 border-t border-line pt-6 text-sm">
        <summary className="cursor-pointer list-none font-medium text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
          Forgot your password?
        </summary>
        <form action={requestReset} className="mt-4 space-y-4">
          <p className="text-[0.8125rem] text-muted">We will email you a link to choose a new one.</p>
          <div>
            <label htmlFor="reset_email" className="label">
              Email
            </label>
            <input id="reset_email" name="reset_email" type="email" required autoComplete="email" className="field" />
          </div>
          <SubmitButton className="btn-ghost w-full" pendingText="Sending…">
            Send reset link
          </SubmitButton>
        </form>
      </details>
    </AuthShell>
  );
}
