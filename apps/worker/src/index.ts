/**
 * SyNECC worker (catalogue M04, M16): runs imports, snapshots, discovery and report jobs off the request path.
 * P1: file imports (Infoblox CSV, Microsoft IPAM export) loaded per customer and source. The job queue
 * (pg-boss on PostgreSQL) arrives with scheduled API connectors.
 */
export * from "./load.js";
export * from "./demo-seed.js";
export * from "./scheduler.js";

export interface Job {
  name: string;
  run(): Promise<void>;
}

export const JOBS: readonly Job[] = [];

export async function runOnce(jobs: readonly Job[] = JOBS): Promise<number> {
  for (const job of jobs) await job.run();
  return jobs.length;
}
