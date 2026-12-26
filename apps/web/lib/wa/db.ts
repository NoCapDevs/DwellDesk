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
  | 'wa_email_result';

export interface WaDb {
  rpc(
    fn: WaRpc,
    args: Record<string, string | number | boolean | object | null>,
  ): PromiseLike<RpcResult>;
}
