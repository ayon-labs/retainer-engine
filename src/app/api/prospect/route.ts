import { json } from "@/lib/http";
import { pickProspect } from "@/lib/prospects";

export const dynamic = "force-dynamic";

export function GET() {
  const prospect = pickProspect(undefined, Math.random);
  return json({
    id: prospect.id,
    name: prospect.name,
    firm: prospect.firm,
    market: prospect.market,
  });
}
