/**
 * SyNECC worker (catalogue M04, M16): runs imports, snapshots, discovery and report jobs off the request path.
 * P0 stub: the job queue (pg-boss on PostgreSQL) and the first connectors arrive in phase P1.
 */
export interface Job {
  name: string;
  run(): Promise<void>;
}

export const JOBS: readonly Job[] = [];

export async function runOnce(jobs: readonly Job[] = JOBS): Promise<number> {
  for (const job of jobs) await job.run();
  return jobs.length;
}
