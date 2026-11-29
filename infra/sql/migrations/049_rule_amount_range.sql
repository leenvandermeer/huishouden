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

-- Eigen onderneming: bijschrijvingen van Vdmeer Consultancy tussen EUR 4.000 en EUR 5.500 zijn het
-- vaste salaris (inkomsten-onderneming); elk ander bedrag is een extra onttrekking (onderneming-extra).
-- Ids volgen stableId('rule', scope|pattern|category[|min-max]). Alleen als beide categorieen bestaan.
insert into categorization_rules (id, pattern, match_scope, category_id, kind, active, min_amount, max_amount)
select 'rule_91b8634e0b6e0e2a5470c631', 'Vdmeer Consultancy', 'counterparty', 'inkomsten-onderneming', 'inkomen', true, 4000, 5500
where exists (select 1 from categories where id = 'inkomsten-onderneming')
  and exists (select 1 from categories where id = 'onderneming-extra')
on conflict (id) do nothing;

insert into categorization_rules (id, pattern, match_scope, category_id, kind, active, min_amount, max_amount)
select 'rule_f8cb041af33cd02c0f957cb5', 'Vdmeer Consultancy', 'counterparty', 'onderneming-extra', 'inkomen', true, null, null
where exists (select 1 from categories where id = 'inkomsten-onderneming')
  and exists (select 1 from categories where id = 'onderneming-extra')
on conflict (id) do nothing;

-- Oude Vdmeer-regels naar inkomsten-onderneming zonder grens zouden de nieuwe indeling overschrijven
-- of elk bedrag als salaris zien: inactief (niet verwijderd). Alleen als de nieuwe regels er staan.
update categorization_rules
set active = false
where active
  and category_id = 'inkomsten-onderneming'
  and min_amount is null
  and max_amount is null
  and lower(trim(pattern)) in ('vdmeer', 'vdmeer consultancy')
  and exists (select 1 from categorization_rules where id = 'rule_91b8634e0b6e0e2a5470c631');
