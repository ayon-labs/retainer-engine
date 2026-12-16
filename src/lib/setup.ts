import { CALL_TYPES, type CallTypeId } from "@/lib/labels";
import {
  BOTTLENECKS,
  pickArchetype,
  pickProspect,
  SetupError,
  type Prospect,
} from "@/lib/prospects";
import type { ArchetypeId } from "@/lib/labels";

export type Setup = {
  setterName: string;
  difficulty: string;
  archetype: ArchetypeId;
  callType: CallTypeId;
  gatekeeper: "yes" | "no";
  prospect: Prospect;
  formBottleneck: string;
};

export function resolveSetup(input: unknown, rng: () => number = Math.random): Setup {
  if (!input || typeof input !== "object") {
    throw new SetupError("Send the practice setup as JSON.");
  }
  const body = input as Record<string, unknown>;
  const setterName = cleanName(body.setterName);
  const difficulty = cleanDifficulty(body.difficulty);
  const archetype = pickArchetype(body.archetype ?? "random", rng);
  const callType = cleanCallType(body.callType);
  const gatekeeper = cleanGatekeeper(body.gatekeeper);
  const prospect = pickProspect(body.prospectId, rng);
  const bottleneckIndex = Math.floor(rng() * BOTTLENECKS.length);
  const formBottleneck = BOTTLENECKS[Math.min(BOTTLENECKS.length - 1, Math.max(0, bottleneckIndex))] as string;
  return { setterName, difficulty, archetype, callType, gatekeeper, prospect, formBottleneck };
}

function cleanName(value: unknown): string {
  if (typeof value !== "string") throw new SetupError("Enter your name.");
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw new SetupError("Enter your name.");
  if (name.length > 40) throw new SetupError("Use a name of 40 characters or fewer.");
  if (/[\u0000-\u001F\u007F]/.test(name)) throw new SetupError("That name has characters we can't store.");
  if (!/\p{L}|\p{N}/u.test(name)) throw new SetupError("Enter your name.");
  return name;
}

function cleanDifficulty(value: unknown): string {
  const level = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(level) || level < 1 || level > 10) {
    throw new SetupError("Set difficulty from 1 to 10.");
  }
  return String(level);
}

function cleanCallType(value: unknown): CallTypeId {
  if (value == null || value === "") return "opt_in";
  const match = CALL_TYPES.find((item) => item.id === value);
  if (!match) throw new SetupError("Choose a call type.");
  return match.id;
}

function cleanGatekeeper(value: unknown): "yes" | "no" {
  if (value == null || value === "" || value === false || value === "no" || value === "false") return "no";
  if (value === true || value === "yes" || value === "true") return "yes";
  throw new SetupError("Set gatekeeper to yes or no.");
}

export { SetupError };
