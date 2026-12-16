/** Broadcast-style short team tag: "Cloud9 Kia" -> "C9", "Team Liquid Alienware" -> "TL", "LYON" -> "LYON". */
export function shortName(name: string): string {
  if (name.length <= 5) return name.toUpperCase();
  const words = name.split(/\s+/);
  const caps = (w: string) => (w.match(/[A-Z0-9]/g) ?? []).join("");
  const first = caps(words[0]);
  if (first.length >= 2) return first;
  const two = caps(words.slice(0, 2).join(""));
  return two.length >= 2 ? two : name.slice(0, 3).toUpperCase();
}

/** Coach-facing team label: "Cloud9 Kia" -> "C9 KIA", "LYON" -> "LYON". */
export function teamTag(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 2) return `${shortName(words[0])} ${words[1].toUpperCase()}`;
  return shortName(name);
}
