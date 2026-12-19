import type { SourceState } from "../types";

/**
 * Thrown by an adapter that cannot answer at all. Returning an empty list instead made a
 * missing secret or an archive in maintenance look exactly like "no hits", which is the
 * one answer a researcher must never get by accident.
 */
export class SourceUnavailable extends Error {
  constructor(
    readonly state: Exclude<SourceState, "ok" | "no-hits">,
    message: string,
  ) {
    super(message);
    this.name = "SourceUnavailable";
  }
}
