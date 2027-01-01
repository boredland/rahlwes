/**
 * For a source that answers in groups without a common ranking (APERTUS: archive and kind,
 * LAGIS: module): one hit from each group in turn, so that a group with thousands of hits does not
 * hide the others. Returns the group and the rank within it for each position in
 * [offset, offset + limit).
 */
export function takeTurns(counts: number[], offset: number, limit: number): { bucket: number; index: number }[] {
  const out: { bucket: number; index: number }[] = [];
  let position = 0;
  for (let index = 0; out.length < limit && counts.some((c) => c > index); index++) {
    for (let bucket = 0; bucket < counts.length && out.length < limit; bucket++) {
      if (counts[bucket]! <= index) continue;
      if (position++ >= offset) out.push({ bucket, index });
    }
  }
  return out;
}
