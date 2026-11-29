export const reportDestinations = [
  { id: "overview", slug: "overzicht", label: "Overzicht", href: "/inzicht?rapport=overzicht#overzicht" },
  { id: "trends", slug: "trends", label: "Trends", href: "/inzicht?rapport=trends#trends" },
  { id: "year", slug: "jaar", label: "Jaar", href: "/inzicht?rapport=jaar#jaar" },
  { id: "month", slug: "maand", label: "Maand", href: "/rapportages" },
  { id: "vermogen", slug: "vermogen", label: "Vermogen", href: "/vermogen" },
] as const;

export type ReportDestinationId = (typeof reportDestinations)[number]["id"];
/** Destinations rendered inside the /inzicht hub; month and vermogen are their own routes. */
export type HubReportDestination = Exclude<ReportDestinationId, "month" | "vermogen">;

export function isHubReportDestination(id: ReportDestinationId): id is HubReportDestination {
  return id !== "month" && id !== "vermogen";
}

export function parseReportSlug(value?: string | null): HubReportDestination {
  if (value === "trends") return "trends";
  if (value === "jaar") return "year";
  // "verwachting" was removed; it and anything unknown fall back to the overview.
  return "overview";
}

export function getReportDestination(report: HubReportDestination) {
  return reportDestinations.find((destination) => destination.id === report)!;
}
