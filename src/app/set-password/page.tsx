import { AuthShell } from "@/components/shell/auth-shell";
import { Banner } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { setPassword } from "./actions";

export const metadata = { title: "Set your password" };

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <AuthShell
      title="Set your password"
      description={`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters. You will use it with your email to sign in.`}
    >
      <form action={setPassword} className="space-y-5">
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
          <Banner tone="error" role="alert">
            {error}
          </Banner>
        ) : null}
        <SubmitButton className="btn-primary w-full" pendingText="Saving…">
          Save password
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
