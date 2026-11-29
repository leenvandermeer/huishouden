import { ThemeSelector } from "@/components/layout/theme-selector";
import { ReadonlyNotice } from "@/components/finance/readonly-notice";
import { FieldLabel, Input, PageHeader, SubmitButton } from "@/components/ui";
import { formatCurrency } from "@/lib/format";
import { requireUser } from "@/modules/auth/service";
import { saveBusinessSalaryCapSetting } from "@/modules/finance/actions";
import { DEFAULT_BUSINESS_SALARY_CAP } from "@/modules/finance/business-income";
import { getBusinessSalaryCap } from "@/modules/finance/data-source";

export default async function SettingsPage() {
  const [user, businessSalaryCap] = await Promise.all([requireUser(), getBusinessSalaryCap()]);
  const canMutate = user.role !== "readonly";

  return (
    <>
      <PageHeader eyebrow="Persoonlijk" title="Instellingen" description="Kies hoe Huishouden er op dit apparaat uitziet en hoe inkomen uit je onderneming wordt ingedeeld." />
      <section className="mx-auto mb-12 w-full max-w-3xl" aria-labelledby="appearance-title">
        <div className="section-head">
          <h2 id="appearance-title">Weergave</h2>
          <p>Licht en donker blijven vaststaan. Automatisch volgt de instelling van je telefoon of computer.</p>
        </div>
        <div className="border border-border border-t-[var(--color-text)] bg-[var(--color-panel-strong)] p-5 md:p-6">
          <p className="text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]">Thema</p>
          <div className="mt-4 max-w-md"><ThemeSelector /></div>
        </div>
      </section>
      <section className="mx-auto mb-12 w-full max-w-3xl" aria-labelledby="business-title">
        <div className="section-head">
          <h2 id="business-title">Onderneming</h2>
          <p>
            Per kalendermaand telt de netto uitkering uit je onderneming (categorie Onderneming) tot dit bedrag als salaris; alles daarboven is extra onttrekking (Onderneming extra).
            Alleen het salarisdeel telt als vast inkomen in de prognose.
          </p>
        </div>
        <div className="border border-border border-t-[var(--color-text)] bg-[var(--color-panel-strong)] p-5 md:p-6">
          {canMutate ? (
            <form action={saveBusinessSalaryCapSetting} className="grid max-w-md gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <FieldLabel htmlFor="business-salary-cap">Salaris uit onderneming per maand (max.)</FieldLabel>
                <Input
                  id="business-salary-cap"
                  name="businessSalaryCap"
                  inputMode="decimal"
                  defaultValue={String(businessSalaryCap).replace(".", ",")}
                  placeholder={String(DEFAULT_BUSINESS_SALARY_CAP)}
                />
              </div>
              <SubmitButton variant="primary" pendingLabel="Opslaan...">Opslaan</SubmitButton>
            </form>
          ) : (
            <ReadonlyNotice>Salaris uit onderneming per maand (max.): {formatCurrency(businessSalaryCap)}. Alleen eigenaar of beheerder kan dit wijzigen.</ReadonlyNotice>
          )}
          <p className="mt-3 text-xs text-[var(--color-text-muted)]">Nu {formatCurrency(businessSalaryCap)}. Leeg laten zet de standaard van {formatCurrency(DEFAULT_BUSINESS_SALARY_CAP)} terug.</p>
        </div>
      </section>
    </>
  );
}
