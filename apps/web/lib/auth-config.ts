/**
 * Sign-in methods. Phone sign-in is off until a real SMS provider is set up
 * (decision 2026-12-12): everyone signs up and signs in with an emailed code.
 * Turning it back on also needs Auth's phone provider enabled (supabase/config.jsonc, dashboard).
 */
export const PHONE_SIGN_IN_ENABLED: boolean = false;
