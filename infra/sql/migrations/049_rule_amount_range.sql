-- Optionele bedraggrens op categorisatieregels.
-- min_amount en max_amount gelden voor de absolute waarde van het bedrag en zijn inclusief;
-- null betekent: geen grens aan die kant. Zie src/modules/finance/rule-amount-range.ts
-- voor de matching en de volgorde (regels met een grens worden als laatste toegepast en winnen).
alter table categorization_rules add column if not exists min_amount numeric null;
alter table categorization_rules add column if not exists max_amount numeric null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'categorization_rules_amount_range_check') then
    alter table categorization_rules
      add constraint categorization_rules_amount_range_check
      check ((min_amount is null or min_amount >= 0)
         and (max_amount is null or max_amount >= 0)
         and (min_amount is null or max_amount is null or min_amount <= max_amount));
  end if;
end $$;
