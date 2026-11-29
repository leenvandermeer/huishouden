import Link from "next/link";
import { Activity, ArrowRight, DatabaseBackup, Fingerprint, KeyRound, Landmark, ListFilter, Route, UserPlus, Users } from "lucide-react";
import { ThemeSelector } from "@/components/layout/theme-selector";
import { Button, FieldLabel, Input, PageHeader, PasswordInput, Select, SubmitButton } from "@/components/ui";
import { changePassword, createUser, disableUser } from "@/modules/auth/actions";
import { getTwoFactorStatus, listManagedUsers, requireUser } from "@/modules/auth/service";
import { saveBusinessSalaryCapSetting } from "@/modules/finance/actions";
import { DEFAULT_BUSINESS_SALARY_CAP } from "@/modules/finance/business-income";
import { getBusinessSalaryCap, getFinanceMetadata } from "@/modules/finance/data-source";
import { getCategorizationRulesLightFromDatabase } from "@/modules/finance/repository";
import { formatCurrency, formatDate } from "@/lib/format";

export default async function ManagementPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const user = await requireUser();
  const [users, dataset, rules, twoFactorStatus, businessSalaryCap] = await Promise.all([
    listManagedUsers(),
    getFinanceMetadata(),
    getCategorizationRulesLightFromDatabase(),
    getTwoFactorStatus(user.id),
    getBusinessSalaryCap(),
  ]);
  const activeRules = rules.filter((rule) => rule.active).length;
  const activeCategories = dataset.categories.filter((category) => !category.validTo).length;
  const canMutate = user.role !== "readonly";
  const canManageUsers = user.role === "owner";
  const activeUserCount = users.filter((managedUser) => !managedUser.disabledAt).length;
  const disabledUserCount = users.length - activeUserCount;
  const statusMessage = getStatusMessage(params?.toegang) ?? getStatusMessage(prefixed("gebruikers", params?.gebruikers));

  return (
    <>
      <PageHeader title="Instellingen" description="Richt je rekeningen en categorieën in en beheer toegang, back-ups en weergave." />

      {statusMessage ? <div className="mb-6 border border-border border-l-2 border-l-[var(--color-success)] bg-[var(--color-panel-strong)] px-4 py-3 text-sm text-[var(--color-text)]" role="status">{statusMessage}</div> : null}
      {!twoFactorStatus.enabled ? (
        <Link href="/instellingen/2fa" className="mb-8 flex items-center justify-between gap-4 border border-border border-l-2 border-l-[var(--color-warning)] bg-[var(--color-panel-strong)] px-4 py-3 text-sm text-[var(--color-text)] hover:bg-[var(--color-surface)]">
          <span>Extra beveiliging met een authenticator staat nog uit.</span>
          <span className={`flex items-center gap-2 ${LABEL}`}>Instellen <ArrowRight aria-hidden="true" size={14} /></span>
        </Link>
      ) : null}

      <ManagementSection id="rekeningen" title="Rekeningen">
        <ManagementLink href="/rekeningen" icon={<Landmark aria-hidden="true" size={18} />} title="Rekeningen" description="Namen, saldi en rekeningsoorten." meta={`${dataset.accounts.length} rekeningen`} />
      </ManagementSection>

      <ManagementSection id="categorieen" title="Categorieën">
        <ManagementLink href="/categorieen" icon={<ListFilter aria-hidden="true" size={18} />} title="Categorieën" description="Onderwerpen zoals wonen en boodschappen." meta={`${activeCategories} actief`} />
      </ManagementSection>

      <ManagementSection id="regels" title="Regels">
        <ManagementLink href="/mappingregels" icon={<Route aria-hidden="true" size={18} />} title="Automatisch indelen" description="Laat nieuwe betalingen meteen de juiste categorie krijgen." meta={`${activeRules} regels`} />
      </ManagementSection>

      {canMutate ? (
        <ManagementSection id="back-up" title="Back-up en herstel">
          <ManagementLink href="/exporteren" icon={<DatabaseBackup aria-hidden="true" size={18} />} title="Back-up en herstel" description="Download een back-up of export, zet een back-up terug of bekijk wijzigingen." meta="Openen" />
          <ManagementLink href="/beheer/productstatus" icon={<Activity aria-hidden="true" size={18} />} title="Productstatus" description="Fouten, ontbrekende bronnen en gebruikte correcties." meta="Controleren" />
        </ManagementSection>
      ) : null}

      <ManagementSection id="toegang" title="Toegang">
        <ManagementLink href="/instellingen/2fa" icon={<Fingerprint aria-hidden="true" size={18} />} title="Authenticator" description="Een extra beveiligingscode bij het inloggen." meta={twoFactorStatus.enabled ? "Actief" : "Instellen"} tone={twoFactorStatus.enabled ? "neutral" : "warning"} />
            <div>
              <details className="group border-b border-border">
                <summary className={SUMMARY}><span className="flex items-center gap-3"><KeyRound aria-hidden="true" size={16} className="text-[var(--color-text-subtle)]" /> Wachtwoord wijzigen</span><ArrowRight aria-hidden="true" size={16} className="text-[var(--color-text-subtle)] transition-transform group-open:rotate-90" /></summary>
                <form action={changePassword} className="grid max-w-[34rem] gap-4 px-1 pb-6">
                  <div><FieldLabel htmlFor="currentPassword">Huidig wachtwoord</FieldLabel><PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required /></div>
                  <div><FieldLabel htmlFor="password">Nieuw wachtwoord</FieldLabel><PasswordInput id="password" name="password" autoComplete="new-password" minLength={12} required /></div>
                  <div><FieldLabel htmlFor="passwordConfirm">Herhaal nieuw wachtwoord</FieldLabel><PasswordInput id="passwordConfirm" name="passwordConfirm" autoComplete="new-password" minLength={12} required /></div>
                  <SubmitButton variant="primary" pendingLabel="Wijzigen...">Wachtwoord wijzigen</SubmitButton>
                </form>
              </details>

              <details className="group border-b border-border">
                <summary className={SUMMARY}>
                  <span className="flex items-center gap-3"><Users aria-hidden="true" size={16} className="text-[var(--color-text-subtle)]" /> Gebruikers</span>
                  <span className="flex items-center gap-3 text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]">{activeUserCount} actief{disabledUserCount ? ` · ${disabledUserCount} uit` : ""} <ArrowRight aria-hidden="true" size={16} className="text-[var(--color-text-subtle)] transition-transform group-open:rotate-90" /></span>
                </summary>
                <div className="pb-6">
                  {canManageUsers ? (
                    <details className="mb-4 border border-border bg-[var(--color-panel-strong)]">
                      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-[0.66rem] uppercase tracking-[0.2em] text-[var(--color-text)] [&::-webkit-details-marker]:hidden"><UserPlus aria-hidden="true" size={14} /> Gebruiker toevoegen</summary>
                      <form action={createUser} className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
                        <div><FieldLabel htmlFor="new-user-name">Naam</FieldLabel><Input id="new-user-name" name="name" required /></div>
                        <div><FieldLabel htmlFor="new-user-email">E-mail</FieldLabel><Input id="new-user-email" name="email" type="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" required /></div>
                        <div><FieldLabel htmlFor="new-user-role">Rol</FieldLabel><Select id="new-user-role" name="role" defaultValue="readonly"><option value="owner">Eigenaar</option><option value="admin">Beheerder</option><option value="readonly">Alleen lezen</option></Select></div>
                        <div><FieldLabel htmlFor="new-user-password">Tijdelijk wachtwoord</FieldLabel><PasswordInput id="new-user-password" name="password" autoComplete="new-password" minLength={12} required /></div>
                        <SubmitButton variant="primary" pendingLabel="Toevoegen..." className="self-end">Toevoegen</SubmitButton>
                      </form>
                    </details>
                  ) : null}

                  <div className="border-t border-border">
                    {users.map((managedUser) => (
                      <article key={managedUser.id} className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-border py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
                        <span className="grid h-8 w-8 place-items-center border border-border text-[0.7rem] text-[var(--color-text-muted)]">{managedUser.name.slice(0, 1).toUpperCase()}</span>
                        <span className="min-w-0">
                          <strong className="block truncate text-sm font-medium text-[var(--color-text)]">{managedUser.name}</strong>
                          <small className="mt-0.5 block truncate text-xs text-[var(--color-text-subtle)]">{managedUser.email} · sinds {formatDate(managedUser.createdAt)}</small>
                        </span>
                        <span className={LABEL}>{managedUser.disabledAt ? "Uitgeschakeld" : roleLabel(managedUser.role)}</span>
                        {canManageUsers && !managedUser.disabledAt && managedUser.id !== user.id ? (
                          <form action={disableUser} className="col-span-3 justify-self-end sm:col-span-1">
                            <input type="hidden" name="userId" value={managedUser.id} />
                            <Button type="submit" variant="danger" size="sm">Uitschakelen</Button>
                          </form>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </div>
              </details>
            </div>
      </ManagementSection>

      <section id="weergave" className="mb-12 scroll-mt-24" aria-labelledby="weergave-title">
        <div className="section-head">
          <h2 id="weergave-title">Weergave en onderneming</h2>
        </div>
        <div className="grid gap-6 border-t border-[var(--color-text)] pt-5 md:grid-cols-2">
          <div>
            <p className={LABEL}>Thema</p>
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">Automatisch volgt de instelling van je telefoon of computer.</p>
            <div className="mt-4 max-w-md"><ThemeSelector /></div>
          </div>
          <div>
            <p className={LABEL}>Salaris uit onderneming per maand</p>
            <p className="mt-2 text-xs leading-5 text-[var(--color-text-muted)]">Tot dit bedrag telt de maandelijkse uitkering uit je onderneming als vast inkomen; alles daarboven is extra onttrekking.</p>
            {canMutate ? (
              <form action={saveBusinessSalaryCapSetting} className="mt-4 grid max-w-md gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div>
                  <FieldLabel htmlFor="business-salary-cap">Salaris uit onderneming per maand (max.)</FieldLabel>
                  <Input id="business-salary-cap" name="businessSalaryCap" inputMode="decimal" defaultValue={String(businessSalaryCap).replace(".", ",")} placeholder={String(DEFAULT_BUSINESS_SALARY_CAP)} />
                </div>
                <SubmitButton variant="primary" pendingLabel="Opslaan...">Opslaan</SubmitButton>
              </form>
            ) : null}
            <p className="money-value mt-3 text-sm text-[var(--color-text)]">Nu {formatCurrency(businessSalaryCap)}{canMutate ? <span className="text-xs text-[var(--color-text-muted)]"> · leeg laten zet de standaard van {formatCurrency(DEFAULT_BUSINESS_SALARY_CAP)} terug</span> : null}</p>
          </div>
        </div>
      </section>
    </>
  );
}

const LABEL = "text-[0.62rem] uppercase tracking-[0.22em] text-[var(--color-text-muted)]";
const SUMMARY = "flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-1 py-3 text-sm font-medium text-[var(--color-text)] [&::-webkit-details-marker]:hidden";

function ManagementSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mb-10 scroll-mt-24" aria-labelledby={`${id}-title`}>
      <div className="section-head">
        <h2 id={`${id}-title`}>{title}</h2>
      </div>
      <div className="border-t border-[var(--color-text)]">{children}</div>
    </section>
  );
}

function ManagementLink({ href, icon, title, description, meta, tone = "neutral" }: { href: string; icon: React.ReactNode; title: string; description: string; meta: string; tone?: "neutral" | "warning" }) {
  const metaColor = tone === "warning" ? "text-[var(--color-warning)]" : "text-[var(--color-text-muted)]";
  return (
    <Link href={href} className="group grid min-h-[4.5rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 border-b border-border px-1 py-3 transition-colors hover:bg-[var(--color-surface)]">
      <span className="text-[var(--color-text-subtle)]">{icon}</span>
      <span className="min-w-0"><strong className="block text-sm font-medium text-[var(--color-text)]">{title}</strong><small className="mt-1 block text-xs leading-5 text-[var(--color-text-muted)]">{description}</small></span>
      <span className="flex items-center gap-3">
        <span className={`whitespace-nowrap text-[0.62rem] uppercase tracking-[0.14em] sm:tracking-[0.22em] ${metaColor}`}>{meta}</span>
        <ArrowRight aria-hidden="true" className="text-[var(--color-text-subtle)] transition-transform group-hover:translate-x-1" size={16} />
      </span>
    </Link>
  );
}

function prefixed(prefix: string, value: string | string[] | undefined) {
  return typeof value === "string" ? `${prefix}-${value}` : undefined;
}

function getStatusMessage(value: string | string[] | undefined) {
  if (!value || Array.isArray(value)) return null;
  const messages: Record<string, string> = {
    "wachtwoord-gewijzigd": "Je wachtwoord is gewijzigd.",
    "huidig-wachtwoord-onjuist": "Het huidige wachtwoord klopt niet.",
    "wachtwoord-ongeldig": "Het nieuwe wachtwoord moet minimaal 12 tekens bevatten.",
    "gebruikers-opgeslagen": "De gebruiker is toegevoegd.",
    "gebruikers-uitgeschakeld": "De gebruiker is uitgeschakeld.",
    "gebruikers-niet-toegestaan": "Je kunt jezelf niet uitschakelen.",
    "gebruikers-ongeldig": "Controleer de gegevens van de gebruiker.",
  };
  return messages[value] ?? null;
}

function roleLabel(role: string) {
  if (role === "owner") return "Eigenaar";
  if (role === "admin") return "Beheerder";
  return "Alleen lezen";
}
