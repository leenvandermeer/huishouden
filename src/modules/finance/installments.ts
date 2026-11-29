/**
 * Afgelopen termijnen stoppen. Bank descriptions such as
 * "Lokale heffingen ... Termijn 8 van 8 Vervaldatum 27 okt 2026" or
 * "GBLT incasso maandelijkse termijn Termijn 9 van 10" tell how many
 * instalments of a series remain. N = M means the series is finished until a
 * new series starts (a new transaction with "termijn 1").
 */
export interface InstallmentInfo {
  number: number;
  total: number;
  /** Instalments still expected after the latest booked one. */
  remaining: number;
}

const INSTALLMENT_PATTERN = /termijn\s+(\d{1,3})\s+van\s+(\d{1,3})/gi;

export function parseInstallment(description?: string | null): InstallmentInfo | undefined {
  if (!description) return undefined;
  // The last "termijn N van M" wins ("maandelijkse termijn Termijn 9 van 10").
  const matches = Array.from(description.matchAll(INSTALLMENT_PATTERN));
  const match = matches.at(-1);
  if (!match) return undefined;
  const number = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isInteger(number) || !Number.isInteger(total) || number < 1 || total < 1 || number > total) return undefined;
  return { number, total, remaining: total - number };
}

export function installmentLabel(info?: InstallmentInfo) {
  if (!info) return undefined;
  if (info.remaining === 0) return "Laatste termijn betaald";
  return `Nog ${info.remaining} ${info.remaining === 1 ? "termijn" : "termijnen"} (termijn ${info.number} van ${info.total} betaald)`;
}

/**
 * Apply the instalment state to a projection source: a finished series yields
 * no source, an open series at most the remaining occurrences, and a source
 * without instalment text stays unchanged.
 */
export function limitByInstallments<T extends { maxOccurrences?: number; note?: string }>(source: T, info?: InstallmentInfo): T | undefined {
  if (!info) return source;
  if (info.remaining === 0) return undefined;
  return { ...source, maxOccurrences: info.remaining, note: installmentLabel(info)?.toLowerCase() };
}
