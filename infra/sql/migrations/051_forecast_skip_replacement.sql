-- "Deze keer ander bedrag" slaat een voorspelde post over en voegt een eenmalige vervanger toe.
-- De overslag onthoudt die vervanger, zodat "Terugzetten" ook de vervanger verwijdert (geen dubbeling).
alter table forecast_event_skips
  add column if not exists replacement_planned_event_id text references planned_cash_events(id) on delete set null;
