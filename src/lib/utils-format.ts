export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function kgFromG(g: number | null | undefined) {
  return g == null ? null : Math.round(g / 100) / 10;
}
export function cmFromMm(mm: number | null | undefined) {
  return mm == null ? null : Math.round(mm) / 10;
}
