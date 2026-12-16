import { ARCHETYPES, type ArchetypeId } from "@/lib/labels";

export type Prospect = {
  id: string;
  name: string;
  firm: string;
  market: string;
};

// Invented people and firms. Markets are real US cities so the call sounds local.
export const PROSPECTS: readonly Prospect[] = [
  { id: "p01", name: "Calder Voss", firm: "Voss & Bramble Injury", market: "Phoenix, Arizona" },
  { id: "p02", name: "Maren Quill", firm: "Quill & Northwind Law", market: "Denver, Colorado" },
  { id: "p03", name: "Ellis Bram", firm: "Bram Hollow Injury Counsel", market: "Tampa, Florida" },
  { id: "p04", name: "Soren Peck", firm: "Peck & Ridgeline Law", market: "Nashville, Tennessee" },
  { id: "p05", name: "Willa Cotter", firm: "Cotter & Copperline Injury", market: "Charlotte, North Carolina" },
  { id: "p06", name: "Harlow Dunn", firm: "Dunn & Saltmarsh Law", market: "Charleston, South Carolina" },
  { id: "p07", name: "Nico Vale", firm: "Vale & Ironwood Injury", market: "Las Vegas, Nevada" },
  { id: "p08", name: "Tess Morrow", firm: "Morrow & Cinder Law", market: "Portland, Oregon" },
  { id: "p09", name: "Jules Crowe", firm: "Crowe & Paperbark Injury", market: "Atlanta, Georgia" },
  { id: "p10", name: "Rhett Solano", firm: "Solano & Bayglass Law", market: "San Diego, California" },
  { id: "p11", name: "Ida Kestrel", firm: "Kestrel & Lowtide Injury", market: "Miami, Florida" },
  { id: "p12", name: "Penn Arrowsmith", firm: "Arrowsmith & Fieldstone Law", market: "Columbus, Ohio" },
  { id: "p13", name: "Lila Brant", firm: "Brant & Oakwhistle Injury", market: "Kansas City, Missouri" },
  { id: "p14", name: "Amos Greer", firm: "Greer & Lanternwick Law", market: "Houston, Texas" },
  { id: "p15", name: "Nova Pell", firm: "Pell & Driftwood Injury", market: "Seattle, Washington" },
  { id: "p16", name: "Caleb Yarrow", firm: "Yarrow & Stonepier Law", market: "Chicago, Illinois" },
  { id: "p17", name: "Freya Moss", firm: "Moss & Kindling Injury", market: "Minneapolis, Minnesota" },
  { id: "p18", name: "Otto Langham", firm: "Langham & Redcedar Law", market: "Raleigh, North Carolina" },
  { id: "p19", name: "Sable Ortiz", firm: "Ortiz & Highmesa Injury", market: "Albuquerque, New Mexico" },
  { id: "p20", name: "Arlo Pender", firm: "Pender & Glassharbor Law", market: "Dallas, Texas" },
];

export const BOTTLENECKS = [
  "intake misses calls after hours",
  "not enough signed cases",
  "leads sit overnight before anyone calls back",
  "the front desk sends callers to voicemail",
  "too many consults and not enough retainers",
  "referral sources have dried up",
  "cost per signed case keeps climbing",
  "no one owns speed to lead",
  "weekend calls never get returned",
  "the attorney is the bottleneck on intake",
] as const;

export function pickWeighted<T extends { weight: number }>(items: readonly T[], rng: () => number): T {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let mark = rng() * total;
  for (const item of items) {
    mark -= item.weight;
    if (mark < 0) return item;
  }
  return items[items.length - 1] as T;
}

export function pickProspect(id: unknown, rng: () => number): Prospect {
  if (typeof id === "string") {
    const found = PROSPECTS.find((prospect) => prospect.id === id);
    if (found) return found;
  }
  const index = Math.floor(rng() * PROSPECTS.length);
  return PROSPECTS[Math.min(PROSPECTS.length - 1, Math.max(0, index))] as Prospect;
}

export function pickArchetype(requested: unknown, rng: () => number): ArchetypeId {
  if (requested === "random" || requested == null || requested === "") {
    return pickWeighted(ARCHETYPES, rng).id;
  }
  const match = ARCHETYPES.find((item) => item.id === requested);
  if (!match) {
    throw new SetupError("Choose a prospect type.");
  }
  return match.id;
}

export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetupError";
  }
}
