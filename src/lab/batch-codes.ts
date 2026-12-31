import { StoreDB } from '../data/store';

/* ---------- Batch codes ---------- */
export function uniqueCode(code: string, taken: Set<string>): string {
  if (!taken.has(code)) return code;
  const m = code.match(/^(.*?)(\d+)$/);
  const head = m ? m[1] : code + '-';
  let n = m ? Number(m[2]) : 1;
  const width = m ? m[2].length : 1;
  let next;
  do {
    n++;
    next = head + String(n).padStart(width, '0');
  } while (taken.has(next));
  return next;
}
export function takenCodes() {
  return new Set(StoreDB.mem.batches.map((b) => b.batch_code));
}
