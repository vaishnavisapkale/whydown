// Reads recent changes, such as deploys, from a text file. Many incidents start
// with a change, but Prometheus, Loki and Tempo don't know about them.
//
// The file has one JSON object per line, so any deploy script can add to it:
//   {"time":"2026-01-31T14:05:00Z","service":"payments","summary":"Deployed 1.4.2"}
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { z } from "zod";
import type { TimeWindow } from "./types.js";

const ChangeSchema = z.object({
  time: z.iso.datetime({ offset: true }).transform((text) => new Date(text)),
  service: z.string().optional(),
  summary: z.string().min(1),
});
export type Change = z.infer<typeof ChangeSchema>;

export interface ChangeLog {
  // The newest changes come first. badLines = how many lines we could not read.
  getChanges(window: TimeWindow): Promise<{ changes: Change[]; badLines: number }>;
}

export function createChangeLog(file: string): ChangeLog {
  return {
    async getChanges({ start, end }) {
      let text: string;
      try {
        text = await readFile(file, "utf8");
      } catch (err) {
        const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
        // Only the file name: this text goes to the LLM, and a full path has your user name in it.
        const name = basename(file);
        throw new Error(missing ? `${name} does not exist (yet)` : `cannot read ${name}`, { cause: err });
      }

      const changes: Change[] = [];
      let badLines = 0;
      for (const line of text.split("\n")) {
        if (line.trim() === "") continue;
        const change = parseLine(line);
        if (!change) badLines++;
        else if (change.time >= start && change.time <= end) changes.push(change);
      }
      changes.sort((a, b) => b.time.getTime() - a.time.getTime());
      return { changes, badLines };
    },
  };
}

function parseLine(line: string): Change | undefined {
  try {
    return ChangeSchema.parse(JSON.parse(line));
  } catch {
    return undefined;
  }
}
