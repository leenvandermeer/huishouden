-- Eenmalige grote posten (rekencontract 3.0.0).
-- one_off_auto is written by the classifier (src/modules/finance/one-off-transactions.ts)
-- after every import, recategorisation and every `npm run db:migrate` (backfill).
-- one_off_override is the user's explicit choice and always wins:
--   effective one-off = coalesce(one_off_override, one_off_auto).
alter table transactions add column if not exists one_off_auto boolean not null default false;
alter table transactions add column if not exists one_off_override boolean null;

create index if not exists transactions_one_off_idx
  on transactions (booked_at)
  where coalesce(one_off_override, one_off_auto);
