export const ARCHETYPES = [
  { id: "vendor_hopper", label: "Vendor hopper", weight: 33 },
  { id: "referral_reliant", label: "Referral reliant", weight: 24 },
  { id: "established_with_intake", label: "Established firm with intake team", weight: 20 },
  { id: "burned_skeptic", label: "Burned skeptic", weight: 16 },
  { id: "new_or_rebuilding", label: "New or rebuilding practice", weight: 7 },
] as const;

export const CALL_TYPES = [
  { id: "opt_in", label: "Opt-in speed to lead" },
  { id: "booked", label: "Booked triage" },
  { id: "cold", label: "Cold" },
  { id: "confirm", label: "Confirmation" },
] as const;

export type ArchetypeId = (typeof ARCHETYPES)[number]["id"];
export type CallTypeId = (typeof CALL_TYPES)[number]["id"];

export function difficultyLabel(level: number): string {
  if (level <= 3) return "Warm";
  if (level <= 6) return "Guarded";
  if (level <= 8) return "Skeptical";
  return "Brutal";
}

export function archetypeLabel(id: string): string {
  return ARCHETYPES.find((item) => item.id === id)?.label ?? id;
}

export function callTypeLabel(id: string): string {
  return CALL_TYPES.find((item) => item.id === id)?.label ?? id;
}

export function formatScore(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function bookedLabel(value: boolean | null | undefined): string {
  if (value === true) return "Booked";
  if (value === false) return "Not booked";
  return "—";
}
