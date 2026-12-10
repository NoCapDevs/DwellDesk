import { jobs } from './jobs';

/**
 * Worker entry point. Reads pgmq queues fed by pg_cron (wired up in roadmap 1.11).
 * Logs ids only — never personal data.
 */
function main(): void {
  console.info(JSON.stringify({ msg: 'worker.started', jobs: Object.keys(jobs) }));
}

main();
