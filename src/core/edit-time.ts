/** A device's clock can be a little off; an edit dated further ahead than this is a mistake. */
export const CLOCK_SLACK_MS = 24 * 3600 * 1000;

/** Now, but always later than the last edit, even if the clock was set back since. */
export function editTime(last?: string): string {
  const now = Date.now();
  const before = Date.parse(last || '') || 0;
  return new Date(before >= now && before < now + CLOCK_SLACK_MS ? before + 1 : now).toISOString();
}
