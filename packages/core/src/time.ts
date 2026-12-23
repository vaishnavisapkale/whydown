const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000 };
const MAX_MS = 24 * UNIT_MS.h; // longer periods would make the queries heavy

// Turns "15m" into 900000 milliseconds. Accepts seconds, minutes and hours.
export function parseDuration(text: string): number {
  const match = /^(\d+)([smh])$/.exec(text);
  if (!match) throw new Error(`"${text}" is not a valid period, use for example 30s, 15m or 2h`);
  const ms = Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
  if (ms === 0 || ms > MAX_MS) throw new Error("the period must be between 1s and 24h");
  return ms;
}
