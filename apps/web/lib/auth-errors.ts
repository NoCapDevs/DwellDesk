/**
 * Supabase Auth answers 429 for three different limits; say which one, in plain words.
 * - one code per address per 60 s: "…you can only request this after 42 seconds."
 * - emails (or SMS) per hour for the whole project: over_email_send_rate_limit / over_sms_send_rate_limit
 * - sign-ins or code checks per network in 5 minutes: over_request_rate_limit
 */
export interface AuthErrorLike {
  status?: number | undefined;
  code?: string | undefined;
  message?: string | undefined;
}

export function rateLimitMessage(error: AuthErrorLike): string {
  const seconds = /after (\d+) seconds?/i.exec(error.message ?? '')?.[1];
  if (seconds) {
    const n = Number(seconds);
    return n <= 1
      ? 'Wait a second, then send the code again.'
      : `A code was just sent. Wait ${n} seconds, then send again.`;
  }
  if (error.code === 'over_email_send_rate_limit')
    return 'Too many sign-in emails this hour. Please try again in an hour.';
  if (error.code === 'over_sms_send_rate_limit')
    return 'Too many sign-in messages this hour. Please try again in an hour.';
  if (error.code === 'over_request_rate_limit')
    return 'Too many tries from this network. Wait 5 minutes and try again.';
  return 'Too many tries. Wait a few minutes and try again.';
}
