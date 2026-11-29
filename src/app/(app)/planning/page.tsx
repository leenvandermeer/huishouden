import Link from "next/link";
import { ArrowDown, ArrowUp, CalendarPlus } from "lucide-react";
import { Button, ButtonLink, FieldLabel, Input, PageHeader, Select, SubmitButton } from "@/components/ui";
import { RowMenu } from "@/components/finance/row-menu";
import { formatCurrency, formatDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/service";
import { overrideForecastOccurrence, removeOneOffCashEvent, saveOneOffCashEvent, skipOneForecastOccurrence, undoSkippedForecastOccurrence } from "@/modules/finance/actions";
import { FINANCIAL_TERMS } from "@/modules/finance/financial-contract";
import type { ForwardPlanningEvent } from "@/modules/finance/forward-planning";
import { getForwardPlanningFromDatabase } from "@/modules/finance/forward-planning-service";

export default async function PlanningPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = (await searchParams) ?? {};
  // Without ?days the list runs to the horizon, as far as Veilig te besteden looks; ?days=30/60/90 still works.
  const requestedDays = parseHorizon(Array.isArray(params.days) ? params.days[0] : params.days);
  const [user, planning] = await Promise.all([
    requireUser(),
    getForwardPlanningFromDatabase(requestedDays ?? 90),
  ]);
  const { model, accounts, skippedEvents } = planning;
  const canMutate = user.role !== "readonly";
  const untilHorizon = requestedDays == null;
  const listEnd = untilHorizon ? model.horizon.date : model.endDate;
  const listDays = model.days.filter((day) => day.date <= listEnd);
  const lowest = listDays.reduce((low, day) => (day.beforeIncome < low.beforeIncome ? day : low), listDays[0] ?? { date: model.asOf, beforeIncome: model.openingBalance, end: model.openingBalance });
  const weeks = model.weeks
    .map((week) => {
      const weekDays = listDays.filter((day) => mondayOf(day.date) === week.key);
      return {
        ...week,
        events: week.events.filter((event) => event.date <= listEnd),
        lowestBalance: weekDays.length ? Math.min(...weekDays.map((day) => day.beforeIncome)) : week.lowestBalance,
      };
    })
    .filter((week) => week.events.length);
  const events = weeks.flatMap((week) => week.events);
  const doubtful = events.filter(isDoubtful);
  const endBalance = listDays.at(-1)?.end ?? model.openingBalance;

  return (
    <div className="planning-home">
      <PageHeader
        eyebrow="Vooruit"
        title={untilHorizon ? "Tot je volgende inkomen" : `De komende ${requestedDays} dagen`}
        description={`Wat er tot en met ${formatDate(listEnd)} binnenkomt en uitgaat.`}
        stats={[
          model.shortfall
            ? { label: FINANCIAL_TERMS.shortfall.label, value: formatCurrency(Math.abs(model.safeToSpend)), detail: `t/m ${formatDate(model.horizon.date)}`, lead: true, tone: "risk" as const }
            : { label: FINANCIAL_TERMS.safeToSpend.label, value: formatCurrency(model.safeToSpend), detail: model.limitedBy === "low_point" ? `beperkt door laagste saldo op ${formatDate(model.lowPoint.date)}` : `t/m ${formatDate(model.horizon.date)}`, lead: true },
          { label: "Laagste saldo", value: formatCurrency(lowest.beforeIncome), detail: formatDate(lowest.date), tone: lowest.beforeIncome < 0 ? "risk" as const : undefined },
          { label: `Saldo op ${formatDate(listEnd)}`, value: formatCurrency(endBalance) },
        ]}
        actions={untilHorizon
          ? <ButtonLink href="/planning?days=90" variant="secondary">Toon 90 dagen</ButtonLink>
          : <ButtonLink href="/planning" variant="secondary">Tot volgend inkomen</ButtonLink>}
      />

      {doubtful.length ? (
        <p className="planning-notice mb-6">
          {doubtful.length} verwachte post{doubtful.length === 1 ? " is" : "en zijn"} onzeker · <a href={`#${eventAnchor(doubtful[0])}`}>Bekijk</a>
        </p>
      ) : null}

      {canMutate ? (
        <details className="planning-editor mb-8 border border-border bg-[var(--color-panel-strong)]">
          <summary><span className="inline-flex items-center gap-2"><CalendarPlus aria-hidden="true" size={16} className="text-[var(--color-text-muted)]" /> Eenmalige post toevoegen</span></summary>
          <form action={saveOneOffCashEvent} className="grid gap-4 p-5 pt-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_9rem_9rem_11rem_minmax(11rem,1fr)_auto] xl:items-end">
            <div><FieldLabel htmlFor="event-label">Naam</FieldLabel><Input id="event-label" name="label" placeholder="Reparatie fiets" required /></div>
            <div><FieldLabel htmlFor="event-amount">Bedrag</FieldLabel><Input id="event-amount" name="amount" inputMode="decimal" placeholder="125,00" required /></div>
            <div><FieldLabel htmlFor="event-direction">Richting</FieldLabel><Select id="event-direction" name="direction"><option value="expense">Uitgave</option><option value="income">Inkomen</option></Select></div>
            <div><FieldLabel htmlFor="event-date">Datum</FieldLabel><Input id="event-date" name="dueOn" type="date" min={model.asOf} max={model.endDate} required /></div>
            <div><FieldLabel htmlFor="event-account">Rekening</FieldLabel><Select id="event-account" name="accountId"><option value="">Nog niet bepaald</option>{accounts.filter((account) => account.type === "betaalrekening").map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</Select></div>
            <SubmitButton variant="primary" pendingLabel="Toevoegen...">Toevoegen</SubmitButton>
          </form>
        </details>
      ) : null}

      <section className="mb-8 space-y-6" aria-labelledby="forward-timeline-title">
        <div className="section-head !mb-0"><h2 id="forward-timeline-title">Van week tot week</h2></div>
        {weeks.map((week) => (
          <section key={week.key} className="border border-border bg-[var(--color-panel-strong)]">
            <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-5 py-4 md:px-6"><h3 className="text-sm font-medium text-[var(--color-text)]">{week.label}</h3><span className="text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]">Laagste saldo <strong className="money-value ml-2 text-sm font-light normal-case tracking-normal text-[var(--color-text)]">{formatCurrency(week.lowestBalance)}</strong></span></header>
            <ul className="divide-y divide-border">
              {week.events.map((event) => <PlanningRow key={event.eventKey} event={event} canMutate={canMutate} />)}
            </ul>
          </section>
        ))}
        {events.length ? (
          <div className="planning-total"><span>Saldo op {formatDate(listEnd)}</span><strong className="money-value">{formatCurrency(endBalance)}</strong></div>
        ) : (
          <p className="border border-border bg-[var(--color-panel-strong)] p-8 text-center text-sm text-[var(--color-text-muted)]">Nog geen geldmomenten. <Link href="/vaste-lasten" className="text-brand underline-offset-4 hover:underline">Plan inkomen en vaste lasten</Link></p>
        )}
      </section>

      {skippedEvents.length ? (
        <details className="planning-editor mb-8 border border-border bg-[var(--color-panel-strong)]">
          <summary>Overgeslagen ({skippedEvents.length})</summary>
          <ul className="divide-y divide-border border-t border-border">
            {skippedEvents.map((event) => (
              <li key={event.eventKey} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs">
                <span><strong className="font-medium text-[var(--color-text)]">{event.label}</strong><span className="ml-2 text-[var(--color-text-muted)]">{formatDate(event.occurrenceDate)}</span></span>
                {canMutate ? <form action={undoSkippedForecastOccurrence}><input type="hidden" name="eventKey" value={event.eventKey} /><Button type="submit" size="sm" variant="secondary">Terugzetten</Button></form> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function PlanningRow({ event, canMutate }: { event: ForwardPlanningEvent; canMutate: boolean }) {
  const income = event.direction === "income";
  const anchor = eventAnchor(event);
  const recurring = event.sourceType === "income" || event.sourceType === "expense" || event.sourceType === "reservation";
  return (
    <li id={anchor} className="planning-row">
      <time dateTime={event.date} className="text-xs text-[var(--color-text-muted)]">{formatDate(event.date)}</time>
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className={income ? "text-[var(--color-success)]" : "text-[var(--color-text-muted)]"}>{income ? <ArrowDown aria-hidden="true" size={14} /> : <ArrowUp aria-hidden="true" size={14} />}</span>
          <strong className="truncate text-sm font-medium text-[var(--color-text)]">{event.label}</strong>
          {isDoubtful(event) && event.checkHref ? <Link href={event.checkHref} className="planning-check">Controleer</Link> : null}
        </div>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">{event.accountLabel} · {event.sourceType === "variable" ? "per week" : event.frequency ? frequencyLabel(event.frequency) : "Eenmalig"} · saldo erna {formatCurrency(event.projectedBalance)}</p>
      </div>
      <strong className={`money-value text-right font-light ${income ? "text-[var(--color-success)]" : "text-[var(--color-text)]"}`}>{income ? "+" : "−"}{formatCurrency(event.amount)}</strong>
      <div className="planning-row__menu">
        {canMutate && recurring ? (
          <RowMenu label={`Acties voor ${event.label} op ${formatDate(event.date)}`}>
            <form action={skipOneForecastOccurrence}>
              <input type="hidden" name="eventKey" value={event.eventKey} />
              <input type="hidden" name="label" value={event.label} />
              <input type="hidden" name="occurrenceDate" value={event.date} />
              <button type="submit" className="row-menu__item">Deze keer overslaan</button>
            </form>
            <form action={overrideForecastOccurrence} className="row-menu__form">
              <input type="hidden" name="eventKey" value={event.eventKey} />
              <input type="hidden" name="label" value={event.label} />
              <input type="hidden" name="occurrenceDate" value={event.date} />
              <input type="hidden" name="direction" value={event.direction} />
              {event.accountId ? <input type="hidden" name="accountId" value={event.accountId} /> : null}
              <FieldLabel htmlFor={`${anchor}-amount`}>Deze keer ander bedrag…</FieldLabel>
              <div className="flex gap-2">
                <Input id={`${anchor}-amount`} name="amount" inputMode="decimal" defaultValue={String(event.amount).replace(".", ",")} required />
                <SubmitButton size="sm" variant="primary" pendingLabel="Bezig...">Opslaan</SubmitButton>
              </div>
            </form>
          </RowMenu>
        ) : canMutate && event.sourceType === "one_off" ? (
          <RowMenu label={`Acties voor ${event.label} op ${formatDate(event.date)}`}>
            <form action={removeOneOffCashEvent}>
              <input type="hidden" name="eventId" value={event.sourceId} />
              <button type="submit" className="row-menu__item text-error">Verwijderen</button>
            </form>
          </RowMenu>
        ) : null}
      </div>
    </li>
  );
}

function isDoubtful(event: ForwardPlanningEvent) {
  return event.sourceType !== "variable" && (event.status === "provisional_estimate" || event.status === "deviation");
}

function eventAnchor(event: ForwardPlanningEvent) {
  return `post-${event.eventKey.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function mondayOf(date: string) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return value.toISOString().slice(0, 10);
}

function parseHorizon(value?: string): 30 | 60 | 90 | undefined {
  return value === "30" ? 30 : value === "60" ? 60 : value === "90" ? 90 : undefined;
}

function frequencyLabel(value: string) {
  return value === "vierwekelijks" ? "Elke 4 weken" : value === "kwartaal" ? "Per kwartaal" : value === "jaarlijks" ? "Jaarlijks" : "Maandelijks";
}
