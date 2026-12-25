// Finds numbers in a sentence and checks whether the facts contain them too.

interface FoundNumber {
  text: string; // as written, such as "1.1 s"
  value: number; // times are converted to milliseconds
  unit: "time" | "percent" | "count" | "none";
}

const TIME_IN_MS: Record<string, number> = {
  ms: 1, millisecond: 1, milliseconds: 1,
  s: 1000, sec: 1000, second: 1000, seconds: 1000,
  min: 60_000, minute: 60_000, minutes: 60_000,
};
const COUNT_WORDS = ["calls", "requests", "times", "x", "lines", "orders"];

// A number that is not part of a word, an ID ("E12") or a version ("1.4.2"),
// followed by an optional unit.
const NUMBER = /(?<![\w.:-])(\d[\d,]*(?:\.\d+)?)(?![\d:]|\.\d)\s?(%|[a-z]+)?/gi;
const DATE_OR_CLOCK = /\d{4}-\d{2}-\d{2}\S*|\d{1,2}:\d{2}(?::\d{2})?/g;

function findNumbers(text: string): FoundNumber[] {
  const found: FoundNumber[] = [];
  for (const [match, digits, word = ""] of text.replace(DATE_OR_CLOCK, " ").matchAll(NUMBER)) {
    const value = Number(digits.replaceAll(",", ""));
    const unit = word.toLowerCase();
    if (unit === "%" || unit === "percent") found.push({ text: match.trim(), value, unit: "percent" });
    else if (Object.hasOwn(TIME_IN_MS, unit)) found.push({ text: match.trim(), value: value * TIME_IN_MS[unit], unit: "time" });
    else if (COUNT_WORDS.includes(unit)) found.push({ text: match.trim(), value, unit: "count" });
    else found.push({ text: digits, value, unit: "none" });
  }
  return found;
}

// Returns the numbers of the sentence that the facts don't support.
export function unsupportedNumbers(sentence: string, facts: { summary: string; numbers?: Record<string, number> }[]): string[] {
  const known = facts.flatMap((fact) => findNumbers(fact.summary));

  // "10 times slower" is not written in any fact, but we can calculate it.
  const ratios = facts.flatMap(({ numbers }) => {
    const { avgMs, avgMsBefore } = numbers ?? {};
    return avgMs && avgMsBefore ? [avgMs / avgMsBefore, avgMsBefore / avgMs] : [];
  });

  const isSupported = ({ value, unit }: FoundNumber): boolean => {
    const near = (other: number, tolerance: number) => Math.abs(value - other) <= tolerance;
    switch (unit) {
      // People round: "about 1 second" is fine for 1005 ms.
      case "time":
        return known.some((k) => k.unit === "time" && near(k.value, k.value * 0.1));
      case "percent":
        return known.some((k) => k.unit === "percent" && near(k.value, 3));
      case "count":
        return known.some((k) => k.unit !== "time" && near(k.value, k.value * 0.1)) || ratios.some((r) => near(r, r * 0.25));
      // No unit: could be a status code, and 502 is something else than 503. Small
      // numbers are allowed, as in "both of the 2 services".
      case "none":
        return value < 10 || known.some((k) => k.value === value);
    }
  };
  return findNumbers(sentence).filter((n) => !isSupported(n)).map((n) => n.text);
}
