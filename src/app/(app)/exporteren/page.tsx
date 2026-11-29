import type { ReactNode } from "react";
import { CalendarClock, Download, FileJson, RotateCcw, Scale, Table } from "lucide-react";
import { AuditLogTable } from "@/components/finance/audit-log-table";
import { Button, ButtonLink, FieldHint, FieldLabel, Input, PageHeader, Select, StatusBadge, type StatItem } from "@/components/ui";
import { requireUser } from "@/modules/auth/service";
import { getExportSnapshot } from "@/modules/finance/export";
import { getAuditLog } from "@/modules/finance/repository";
import { getBackupReadiness } from "@/modules/finance/backup-readiness";
import { RESTORE_SECTIONS } from "@/modules/finance/restore";
import { formatDate } from "@/lib/format";

export default async function ExportPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const params = (await searchParams) ?? {};
  const restoreStatus = typeof params.restore === "string" ? params.restore : undefined;
  const restoreRows = typeof params.rows === "string" ? params.rows : undefined;
  const restoreExportedAt = typeof params.exportedAt === "string" ? params.exportedAt : undefined;
  const restoreMessage = typeof params.message === "string" ? params.message : undefined;
  const restoreNew = typeof params.new === "string" ? params.new : undefined;
  const restoreOverwrite = typeof params.overwrite === "string" ? params.overwrite : undefined;
  const restoreRemove = typeof params.remove === "string" ? params.remove : undefined;
  const restoredSections = typeof params.sections === "string" ? params.sections : undefined;
  if (user.role === "readonly") {
    return <PageHeader title="Back-up en herstel" description="Alleen een eigenaar of beheerder kan back-ups en exports maken." />;
  }
  const [snapshot, readiness, auditEntries] = await Promise.all([getExportSnapshot("json"), getBackupReadiness(), getAuditLog(150)]);
  const rows = Object.entries(snapshot.manifest.tables);
  const canRestore = user.role === "owner";
  const totalRows = rows.reduce((sum, [, info]) => sum + info.rows, 0);

  return (
    <>
      <PageHeader
        title="Back-up en herstel"
        description="Bewaar een kopie van je gegevens, zet een back-up terug of bekijk wat er is gewijzigd."
        stats={[
          backupStat("Laatste back-up", readiness.lastBackupAt ? formatDate(readiness.lastBackupAt) : "Nog niet gemaakt", readiness.backupStatus),
          backupStat("Laatste dry-run", readiness.lastDryRunAt ? formatDate(readiness.lastDryRunAt) : "Nog niet getest", readiness.rehearsalStatus),
          backupStat("Laatste herstel", readiness.lastRestoreAt ? formatDate(readiness.lastRestoreAt) : "Nog nooit nodig", readiness.lastRestoreAt ? "good" : "attention"),
          { label: "Rijen in back-up", value: totalRows.toLocaleString("nl-NL"), detail: `${rows.length} tabellen` },
        ]}
      />

      <section id="downloads" className="mb-12 scroll-mt-24" aria-labelledby="downloads-title">
        <div className="section-head">
          <h2 id="downloads-title">Downloaden</h2>
        </div>
        <div className="border-t border-[var(--color-text)]">
          <DownloadRow href="/api/export?format=json" icon={<FileJson aria-hidden="true" size={16} />} title="Volledige back-up" meta={`JSON · ${totalRows.toLocaleString("nl-NL")} rijen`} primary />
          <DownloadRow href="/api/export?format=csv" icon={<Table aria-hidden="true" size={16} />} title="Transacties" meta="CSV" />
          <DownloadRow href="/api/export/forward" icon={<CalendarClock aria-hidden="true" size={16} />} title="Planning" meta="CSV" />
          <DownloadRow href="/api/export/wealth" icon={<Scale aria-hidden="true" size={16} />} title="Vermogen" meta="CSV" />
        </div>
        <details className="group mt-4 border-b border-border">
          <summary className={SUMMARY}>Wat zit er in de back-up? <span className={CARD_LABEL}>{rows.length} tabellen</span></summary>
          <div className="table-responsive pb-4">
            <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
              <thead className="border-b border-border text-[0.6rem] uppercase tracking-[0.2em] text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-1 py-3 font-normal">Tabel</th>
                  <th className="px-1 py-3 text-right font-normal">Rijen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(([table, info]) => (
                  <tr key={table}>
                    <td className="px-1 py-2.5 text-[var(--color-text)]">{table}</td>
                    <td className="money-value px-1 py-2.5 text-right text-[var(--color-text-muted)]">{info.rows.toLocaleString("nl-NL")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section id="herstel" className="mb-12 scroll-mt-24" aria-labelledby="restore-title">
        <div className="section-head">
          <h2 id="restore-title">Herstellen</h2>
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          {canRestore ? (
          <form action="/api/restore" method="post" encType="multipart/form-data" className="border border-border border-t-[var(--color-text)] bg-[var(--color-panel-strong)] p-5 md:p-6">
            {restoreStatus ? (
              <div className="mb-4 border border-border bg-[var(--color-surface)] p-4 text-xs leading-5 text-[var(--color-text-muted)]">
                {restoreStatus === "dry-run-ok" ? <StatusBadge tone="success">Dry-run akkoord</StatusBadge> : null}
                {restoreStatus === "hersteld" ? <StatusBadge tone="success">Restore uitgevoerd</StatusBadge> : null}
                {restoreStatus === "fout" ? <StatusBadge tone="warning">Restore fout</StatusBadge> : null}
                {restoreStatus === "geen-rechten" ? <StatusBadge tone="warning">Geen rechten</StatusBadge> : null}
                {restoreRows ? <p className="mt-2">Back-up bevat {restoreRows} rijen. Exportdatum: {restoreExportedAt ?? "onbekend"}.</p> : null}
                {restoreOverwrite ? <p className="mt-2"><strong>Conflictpreview:</strong> {restoreNew ?? "0"} nieuw, {restoreOverwrite} wordt overschreven en {restoreRemove ?? "0"} verdwijnt. Selectie: {restoredSections ?? "volledig"}.</p> : null}
                {restoreMessage ? <p className="mt-2 text-[var(--color-warning)]">{restoreMessage}</p> : null}
              </div>
            ) : null}
            <FieldLabel htmlFor="backupFile">JSON back-upbestand</FieldLabel>
            <Input id="backupFile" name="backupFile" type="file" accept="application/json,.json" required />
            <div className="mt-4">
              <FieldLabel htmlFor="restoreSection">Wat wil je herstellen?</FieldLabel>
              <Select id="restoreSection" name="sections" defaultValue="all">
                {Object.entries(RESTORE_SECTIONS).map(([value, section]) => <option key={value} value={value}>{section.label}</option>)}
              </Select>
            </div>
            <FieldHint>Dry-run valideert checksums en toont hoeveel rijen nieuw zijn, worden overschreven of verdwijnen. Alleen exact hetzelfde bestand én dezelfde selectie kan daarna binnen 30 minuten worden hersteld.</FieldHint>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="submit" name="mode" value="dry-run" variant="secondary">
                <FileJson aria-hidden="true" size={14} /> Dry-run controleren
              </Button>
              <Button type="submit" name="mode" value="restore" variant="danger">
                <RotateCcw aria-hidden="true" size={14} /> Restore uitvoeren
              </Button>
            </div>
          </form>
          ) : (
            <p className="border-t border-[var(--color-text)] pt-4 text-sm text-[var(--color-text-muted)]">
              {restoreStatus === "geen-rechten" && restoreMessage ? <span className="mb-2 block text-[var(--color-warning)]">{restoreMessage}</span> : null}
              Alleen de eigenaar kan een back-up terugzetten.
            </p>
          )}
          <details className="group self-start border-b border-border">
            <summary className={SUMMARY}>Wat gebeurt er bij herstel?</summary>
            <ul className="space-y-2 pb-4 text-sm leading-6 text-[var(--color-text-muted)]">
              <li>Alleen de gekozen gegevensgroep wordt vervangen; een volledige restore blijft beschikbaar.</li>
              <li>Gebruikers en actieve sessies blijven bestaan.</li>
              <li>De restore draait in een database-transactie.</li>
              <li>Dry-run en restore worden vastgelegd bij Wijzigingen.</li>
            </ul>
          </details>
        </div>
      </section>

      <section id="wijzigingen" className="mb-12 scroll-mt-24" aria-labelledby="audit-title">
        <div className="section-head">
          <h2 id="audit-title">Wijzigingen</h2>
          <p>Gevoelige velden zoals IBAN en e-mail worden afgeschermd.</p>
        </div>
        <AuditLogTable entries={auditEntries} />
      </section>
    </>
  );
}

const SUMMARY = "flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-1 py-3 text-sm text-[var(--color-text)] [&::-webkit-details-marker]:hidden";

function DownloadRow({ href, icon, title, meta, primary = false }: { href: string; icon: ReactNode; title: string; meta: string; primary?: boolean }) {
  return (
    <div className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 border-b border-border px-1 py-3">
      <span className="text-[var(--color-text-subtle)]">{icon}</span>
      <span className="min-w-0"><strong className="block text-sm font-medium text-[var(--color-text)]">{title}</strong><small className={`mt-0.5 block ${CARD_LABEL}`}>{meta}</small></span>
      <ButtonLink href={href} variant={primary ? "primary" : "secondary"} size="sm"><Download aria-hidden="true" size={14} /> Download</ButtonLink>
    </div>
  );
}

const CARD_LABEL = "text-[0.62rem] font-normal uppercase tracking-[0.22em] text-[var(--color-text-muted)]";

function backupStat(label: string, value: string, status: "good" | "attention" | "missing"): StatItem {
  const statusLabel = status === "good" ? "In orde" : status === "attention" ? "Controleren" : "Actie nodig";
  return { label, value, detail: statusLabel, tone: status === "missing" ? "risk" : undefined };
}
