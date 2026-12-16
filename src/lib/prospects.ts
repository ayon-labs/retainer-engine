import { ARCHETYPES, type ArchetypeId } from "@/lib/labels";

export type ProspectGender = "male" | "female";

export type Prospect = {
  id: string;
  name: string;
  gender: ProspectGender;
  firm: string;
  market: string;
};

// Invented people and firms. Fourteen of twenty first names are male.
export const PROSPECTS: readonly Prospect[] = [
  { id: "p01", name: "Calder Voss", gender: "male", firm: "Voss & Bramble Injury", market: "Phoenix, Arizona" },
  { id: "p02", name: "Maren Quill", gender: "female", firm: "Quill & Northwind Law", market: "Denver, Colorado" },
  { id: "p03", name: "Ellis Bram", gender: "male", firm: "Bram Hollow Injury Counsel", market: "Tampa, Florida" },
  { id: "p04", name: "Soren Peck", gender: "male", firm: "Peck & Ridgeline Law", market: "Nashville, Tennessee" },
  { id: "p05", name: "Willa Cotter", gender: "female", firm: "Cotter & Copperline Injury", market: "Charlotte, North Carolina" },
  { id: "p06", name: "Holden Dunn", gender: "male", firm: "Dunn & Saltmarsh Law", market: "Charleston, South Carolina" },
  { id: "p07", name: "Nico Vale", gender: "male", firm: "Vale & Ironwood Injury", market: "Las Vegas, Nevada" },
  { id: "p08", name: "Tess Morrow", gender: "female", firm: "Morrow & Cinder Law", market: "Portland, Oregon" },
  { id: "p09", name: "Jules Crowe", gender: "male", firm: "Crowe & Paperbark Injury", market: "Atlanta, Georgia" },
  { id: "p10", name: "Rhett Solano", gender: "male", firm: "Solano & Bayglass Law", market: "San Diego, California" },
  { id: "p11", name: "Ida Kestrel", gender: "female", firm: "Kestrel & Lowtide Injury", market: "Miami, Florida" },
  { id: "p12", name: "Penn Arrowsmith", gender: "male", firm: "Arrowsmith & Fieldstone Law", market: "Columbus, Ohio" },
  { id: "p13", name: "Lila Brant", gender: "female", firm: "Brant & Oakwhistle Injury", market: "Kansas City, Missouri" },
  { id: "p14", name: "Amos Greer", gender: "male", firm: "Greer & Lanternwick Law", market: "Houston, Texas" },
  { id: "p15", name: "Nolan Pell", gender: "male", firm: "Pell & Driftwood Injury", market: "Seattle, Washington" },
  { id: "p16", name: "Caleb Yarrow", gender: "male", firm: "Yarrow & Stonepier Law", market: "Chicago, Illinois" },
  { id: "p17", name: "Freya Moss", gender: "female", firm: "Moss & Kindling Injury", market: "Minneapolis, Minnesota" },
  { id: "p18", name: "Otto Langham", gender: "male", firm: "Langham & Redcedar Law", market: "Raleigh, North Carolina" },
  { id: "p19", name: "Silas Ortiz", gender: "male", firm: "Ortiz & Highmesa Injury", market: "Albuquerque, New Mexico" },
  { id: "p20", name: "Arlo Pender", gender: "male", firm: "Pender & Glassharbor Law", market: "Dallas, Texas" },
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
