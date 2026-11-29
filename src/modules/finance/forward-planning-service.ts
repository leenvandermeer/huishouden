import { buildForwardPlanning } from "./forward-planning";
import { collectForecastSources, getForecastEventSkipsFromDatabase } from "./repository";

/** Planning projects the same sources with the same engine as Vandaag (rekencontract v3). */
export async function getForwardPlanningFromDatabase(horizonDays: 30 | 60 | 90) {
  const [bundle, skippedEvents] = await Promise.all([collectForecastSources(), getForecastEventSkipsFromDatabase()]);
  return {
    model: buildForwardPlanning({
      asOf: bundle.asOf,
      horizonDays,
      openingBalance: bundle.openingBalance,
      sources: bundle.sources,
      skippedEventKeys: bundle.skippedEventKeys,
      dailyVariableRate: bundle.dailyVariableRate,
      seasonalFactors: bundle.seasonalFactors,
      limitedSpendingHistory: bundle.limitedSpendingHistory,
    }),
    accounts: bundle.accounts,
    skippedEvents,
  };
}
