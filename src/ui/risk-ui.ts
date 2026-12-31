// Words added to the message when a batch is marked contaminated, pointing
// at the relatives that may share the problem.
import type { Batch } from '../core/types';
import { relativesAtRisk } from '../lab/contam-risk';

export function atRiskNote(b: Batch): string {
  const n = relativesAtRisk(b).length;
  if (!n) return '';
  return ' ' + n + (n === 1 ? ' related batch' : ' related batches') + ' may be at risk; open the batch to see which.';
}
