import type { SourceState } from "../types.ts";

/**
 * Thrown by an adapter that cannot answer at all. Returning an empty list instead made a
 * missing secret or an archive in maintenance look exactly like "no hits", which is the
 * one answer a researcher must never get by accident.
 */
export class SourceUnavailable extends Error {
  // Not a parameter property: Node runs these files by stripping types, and parameter
  // properties are TypeScript syntax that cannot simply be erased.
  readonly state: Exclude<SourceState, "ok" | "no-hits">;

  constructor(state: Exclude<SourceState, "ok" | "no-hits">, message: string) {
    super(message);
    this.state = state;
    this.name = "SourceUnavailable";
  }
}
