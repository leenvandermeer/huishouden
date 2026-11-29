-- Huishoudbrede instellingen als sleutel/waarde. Eerste gebruik: business_salary_cap, het deel van
-- de netto uitkering uit de eigen onderneming per kalendermaand dat als salaris telt (standaard
-- EUR 5.500; zie src/modules/finance/business-income.ts). Geen rij betekent: de standaardwaarde.
create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_by text references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
