import { getFixedExpenses } from "@/modules/finance/data-source";
import { getDashboardInsightFromDatabase } from "@/modules/finance/repository";
import { getForwardPlanningFromDatabase } from "@/modules/finance/forward-planning-service";
import { requireUser } from "@/modules/auth/service";
import { InzichtClient } from "./inzicht-client";
import { parseReportSlug } from "@/lib/report-destinations";

export default async function InsightPage({ searchParams }: { searchParams?: Promise<{ rapport?: string }> }) {
  const params = (await searchParams) ?? {};
  await requireUser();
  const [insight, fixedExpenses, planning] = await Promise.all([
    getDashboardInsightFromDatabase(),
    getFixedExpenses(),
    getForwardPlanningFromDatabase(90),
  ]);
  const latestYear = (insight.latestMonth ?? new Date().toISOString().slice(0, 7)).slice(0, 4);

  return <InzichtClient insight={insight} fixedExpenses={fixedExpenses} year={latestYear} initialReport={parseReportSlug(params.rapport)} safeToSpend={planning.model.safeToSpend} lowestBalance={planning.model.lowestBalance} />;
}
