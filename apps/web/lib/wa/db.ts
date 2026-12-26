type RpcResult = { data: unknown; error: { code: string } | null };

/** The key-checked database functions WhatsApp code may call (anon key + WA_WEBHOOK_KEY). */
export type WaRpc =
  | 'wa_receive'
  | 'wa_claim_inbound'
  | 'wa_inbound_done'
  | 'wa_people'
  | 'wa_answer'
  | 'wa_pgs'
  | 'wa_ask_action'
  | 'wa_run_action'
  | 'wa_waiting'
  | 'wa_open_complaints'
  | 'wa_approvals'
  | 'wa_approval'
  | 'wa_decide'
  | 'wa_fix_complaint'
  | 'wa_resident_tap'
  | 'wa_resident_code'
  | 'wa_reserve_reply'
  | 'wa_reply_result'
  | 'wa_status'
  | 'wa_claim_alerts'
  | 'wa_alert_result'
  | 'wa_claim_emails'
  | 'wa_email_result'
  | 'wa_claim_warnings'
  | 'wa_warning_sent';

/** Too busy, or not reached (no code). Anything else would only be refused again. */
export const busy = (code: string | undefined) => !code || /^(PGRST0|08|40|53|57)/.test(code);

export const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Records what was done. Tried again when the database is busy: a send that isn't recorded could go twice.
 * Each of these can safely run twice.
 */
export async function record(
  db: WaDb,
  fn: Extract<WaRpc, 'wa_alert_result' | 'wa_reply_result' | 'wa_inbound_done' | 'wa_email_result'>,
  args: Record<string, string | number | boolean | object | null>,
  waits: readonly number[] = [250, 1000, 3000],
): Promise<RpcResult> {
  for (const wait of waits) {
    const result = await Promise.resolve(db.rpc(fn, args)).catch(() => null);
    if (result && !(result.error && busy(result.error.code))) return result;
    await pause(wait);
  }
  return db.rpc(fn, args);
}

export interface WaDb {
  rpc(
    fn: WaRpc,
    args: Record<string, string | number | boolean | object | null>,
  ): PromiseLike<RpcResult>;
}
