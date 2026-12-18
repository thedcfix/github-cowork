/**
 * Formats an execution duration in milliseconds into hours, minutes, and seconds
 * (integer seconds granularity — no sub-second units).
 * Hours are shown only when > 0; minutes are shown only when > 0.
 */
export function formatExecutionDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(' ');
}
