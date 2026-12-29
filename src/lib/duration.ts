/**
 * Human-friendly duration formatting.
 *
 * Track totals are large (the Backend track is ~4400 minutes), and "4422 min"
 * is unreadable. Show minutes only for short spans, hours for course-length
 * spans, and days once a track exceeds ~100 hours. Per-lesson labels keep
 * using raw minutes elsewhere; this is for aggregate totals.
 */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 10) {
    const tenth = Math.round(hours * 10) / 10;
    return `${tenth} h`;
  }
  if (hours < 100) return `${Math.round(hours)} h`;
  const days = Math.round((hours / 24) * 10) / 10;
  return `${days} d`;
}
