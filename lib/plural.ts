/** plural(2, "film", "filmy", "filmov") → „2 filmy“ */
export function plural(count: number, one: string, few: string, many: string): string {
  return `${count} ${count === 1 ? one : count >= 2 && count <= 4 ? few : many}`;
}

export const films = (count: number) => plural(count, "film", "filmy", "filmov");

/** Zaokrúhlený čas: „asi 12 min“, „asi 2 h 10 min“. */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "menej ako minúta";
  if (minutes < 60) return `asi ${minutes} min`;
  const rest = Math.round((minutes % 60) / 10) * 10;
  const hours = Math.floor(minutes / 60) + (rest === 60 ? 1 : 0);
  return `asi ${hours} h${rest && rest !== 60 ? ` ${rest} min` : ""}`;
}
