/** "1933-1945" or "1938", as given with `--jahre`. */
export function yearRange(years: string, source: string): [from: number, to: number] {
  const found = /^\s*(\d{4})(?:\s*[-–]\s*(\d{4}))?\s*$/.exec(years);
  if (!found) throw new Error(`${source}: Jahre bitte als 1933-1945 oder 1938 angeben, nicht „${years}“.`);
  const from = Number(found[1]);
  const to = Number(found[2] ?? found[1]);
  return from <= to ? [from, to] : [to, from];
}
