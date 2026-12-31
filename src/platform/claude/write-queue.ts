// Sends changes to the database: one write at a time per document (the latest
// version wins), four in flight overall, trying again when the host is busy.
import { noteProblem } from '../../core/problems';
import type { DocBody, HostDb, HostError } from './host';

interface Job {
  record: DocBody | null;
}
const TRANSIENT = ['unavailable', 'resource_exhausted', 'store_unavailable', 'rate_limited', 'upstream_error'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface QueueHost {
  db(): HostDb;
  /** The document as it should be stored. */
  bodyFor(path: string, record: DocBody): Promise<DocBody>;
  /** The number waiting has changed. */
  changed(): void;
  /** A change could not be saved. */
  gaveUp(path: string): void;
}

export class WriteQueue {
  /** Path -> record (null: delete), not yet confirmed. */
  readonly pending = new Map<string, Job>();
  failed = 0;
  private readonly running = new Set<string>();
  private active = 0;

  constructor(private readonly host: QueueHost) {}

  add(path: string, record: object | null): void {
    this.pending.delete(path);
    this.pending.set(path, { record: record === null ? null : ({ ...record } as DocBody) });
    this.host.changed();
    this.pump();
  }

  private pump(): void {
    for (const [path, job] of this.pending) {
      if (this.active >= 4) break;
      if (this.running.has(path)) continue;
      this.running.add(path);
      this.active++;
      this.run(path, job);
    }
  }

  private async run(path: string, job: Job): Promise<void> {
    let delay = 1000;
    for (;;) {
      try {
        const ref = this.host.db().doc(path);
        if (job.record === null) await ref.delete();
        else await ref.set(await this.host.bodyFor(path, job.record));
        break;
      } catch (e) {
        // data: URL fetch failures have no code; treat them as permanent.
        const code = (e as HostError | null)?.code;
        if (code && TRANSIENT.indexOf(code) >= 0 && this.pending.get(path) === job) {
          await sleep(delay);
          delay = Math.min(delay * 2, 30000);
          continue;
        }
        if (this.pending.get(path) === job) {
          this.failed++;
          noteProblem('save', 'Saving failed: ' + path.split('/').slice(-2)[0], e);
          this.host.gaveUp(path);
        }
        break;
      }
    }
    if (this.pending.get(path) === job) this.pending.delete(path);
    this.running.delete(path);
    this.active--;
    this.host.changed();
    this.pump();
  }
}
