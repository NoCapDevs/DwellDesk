/**
 * Job registry. Each job is idempotent and receives an explicit orgId: the worker uses the
 * service role key, so every query MUST filter by org_id (techstack.md → Database rules 2).
 */
export interface JobContext {
  readonly orgId: string;
  readonly requestId: string;
  readonly now: Date;
}

export type JobHandler = (ctx: JobContext, payload: unknown) => Promise<void>;

export const jobs: Record<string, JobHandler> = {
  // 'invoice.generate': roadmap 1.11
  // 'receipt.render':   roadmap 1.13
  // 'outbox.dispatch':  roadmap 1.14
};
