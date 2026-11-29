import { requireUser } from "@/modules/auth/service";
import { getForwardPlanningFromDatabase } from "@/modules/finance/forward-planning-service";
import { ScenarioClient } from "./scenario-client";

export default async function ScenarioPage() {
  const [user, planning] = await Promise.all([requireUser(), getForwardPlanningFromDatabase(90)]);
  // Same engine and sources as Vandaag, so the baseline equals Veilig te besteden there.
  return <ScenarioClient planning={planning.model} safeToSpend={planning.model.safeToSpend} safeThrough={planning.model.horizon.date} canExport={user.role !== "readonly"} />;
}
