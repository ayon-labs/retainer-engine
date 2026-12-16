export function publicSetterName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Setter";
  const first = parts[0];
  if (parts.length === 1) return first;
  const last = parts[parts.length - 1] ?? "";
  const initial = [...last].find((char) => /\p{L}|\p{N}/u.test(char));
  if (!initial) return first;
  return `${first} ${initial.toLocaleUpperCase()}.`;
}
