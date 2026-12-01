/** The plain messages a run stops with when the storefront password is missing or refused. No server imports. */
export const PASSWORD_NEEDED_MESSAGE =
  "The store is password protected, so the audit stopped instead of checking the password page. Add SEO_STOREFRONT_PASSWORD in Vercel (Settings, Environment Variables) with the storefront password from Shopify (Online Store, Preferences), redeploy, and run the audit again.";
export const PASSWORD_REJECTED_MESSAGE =
  "The storefront password was not accepted. Check that SEO_STOREFRONT_PASSWORD in Vercel matches the password in Shopify (Online Store, Preferences), redeploy, and run the audit again.";
export const SIGN_IN_FAILED_MESSAGE = "Couldn't sign in past the storefront password because the store didn't answer. Run the audit again in a minute.";

export type StopCode = "password_needed" | "password_rejected" | "sign_in_failed";
export const STOP_MESSAGES: Record<StopCode, string> = {
  password_needed: PASSWORD_NEEDED_MESSAGE,
  password_rejected: PASSWORD_REJECTED_MESSAGE,
  sign_in_failed: SIGN_IN_FAILED_MESSAGE,
};

/** Which storefront stop a saved run's error is, if any. */
export function stopCodeOf(error: string | null | undefined): StopCode | null {
  if (!error) return null;
  return (Object.keys(STOP_MESSAGES) as StopCode[]).find((k) => STOP_MESSAGES[k] === error) ?? null;
}
