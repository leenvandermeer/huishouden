# Back-up, integriteit en herstel

De volledige JSON-back-up is bedoeld voor herstel. CSV-bestanden zijn bedoeld voor analyse en zijn geen restoreformaat.

## Integriteitscontrole

Nieuwe JSON-back-ups bevatten SHA-256-checksums voor iedere tabel en voor de volledige dataset. Een dry-run controleert toepassing, schemaversie, rijenaantallen en checksums. Oudere schema-v1-back-ups zonder checksum blijven leesbaar, maar worden als `legacy` gemarkeerd.

Een restore kan alleen plaatsvinden nadat dezelfde eigenaar in de voorafgaande 30 minuten een geslaagde dry-run met exact hetzelfde bestand én dezelfde gegevensselectie heeft uitgevoerd. De goedkeuring is eenmalig en wordt na gebruik ongeldig. De dry-run rapporteert per tabel hoeveel rijen nieuw zijn, worden overschreven of verdwijnen. De eigenaar kan de volledige back-up of alleen planning/vaste lasten, categorisatieregels, rapportstatussen of auditlog herstellen. Alleen de gekozen tabellen worden vervolgens binnen één database-transactie vervangen; gebruikers en actieve sessies blijven buiten de restore. Schema-v1-back-ups van vóór nieuwere tabellen blijven compatibel en krijgen voor ontbrekende optionele verzamelingen veilige standaardwaarden.

Budgetten bestaan niet meer in het product. Nieuwe back-ups bevatten de tabellen `budgets`, `annual_budgets` en `hidden_budget_items` niet. Oudere back-ups met die verzamelingen blijven herstelbaar: de budgetdata wordt stil genegeerd en de checksum wordt over het ongewijzigde bestand gecontroleerd. De budgettabellen zijn met migratie `047_drop_budgets.sql` uit de database verwijderd. Een verzoek om alleen het oude onderdeel "Budgetten" te herstellen wordt geweigerd.

## Database-dump bij deploy

Naast de JSON-back-up uit de app maakt iedere productie-deploy vóór de migraties automatisch een volledige PostgreSQL-dump (`pg_dump -Fc`) in `backups/pre-deploy-<commit>-<UTC-tijdstip>.dump` op de server. De deploy stopt als die dump faalt of leeg is. De laatste 10 deploy-dumps blijven bewaard. Een dump bevat de hele database, ook gebruikers en sessies, en is bedoeld om een mislukte migratie of deploy terug te draaien, niet voor gedeeltelijk herstel.

Terugzetten, met de app gestopt:

```bash
docker exec -i huishouden-postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' \
  < backups/pre-deploy-<commit>-<UTC-tijdstip>.dump
```

Oefen dit bij voorkeur eerst op een aparte database, bijvoorbeeld met `-d huishouden_rehearsal` na `createdb`. `bash scripts/rollback-remote.sh --list` toont de beschikbare dumps. Een dump is geen vervanging van de wekelijkse JSON-back-up: hij staat op dezelfde server als de database.

## Datums in de JSON-back-up

Kolommen van het type `date` (zoals `booked_at`, `next_due_on`, `balance_date`, `valid_from` en `valid_to`) staan in de export als `YYYY-MM-DD`. Oudere back-ups bevatten hiervoor ISO-tijdstempels zoals `2026-03-14T23:00:00.000Z`, gemaakt op een server die niet in UTC draaide. Restore accepteert beide vormen. Een tijdstempel wordt afgerond op de dichtstbijzijnde UTC-middernacht; zo komt de oorspronkelijke kalenderdatum terug voor elke servertijdzone tussen UTC−12 en UTC+12, en verschuift er geen dag, ongeacht de tijdzone van de server die herstelt. De export leest `date`-kolommen als tekst via een eigen typeparser in het exportpad; de rest van de app blijft `Date`-objecten krijgen. De checksum wordt altijd over de onbewerkte gegevens in het bestand berekend, dus oude back-ups blijven geldig.

## Sleutelbeheer

- `TOTP_ENCRYPTION_KEY` versleutelt 2FA-geheimen en moet 64 willekeurige hex-tekens bevatten.
- Bewaar productiegeheimen uitsluitend in `infra/.env.prod` op de server; dit bestand wordt niet gesynchroniseerd of opgenomen in een back-up.
- Roteer de sleutel alleen met een vooraf getest migratieplan voor bestaande 2FA-geheimen.
- Deel JSON-back-ups niet via onbeveiligde e-mail: ze bevatten financiële persoonsgegevens.

## Controlefrequentie

- Maak minimaal wekelijks een volledige JSON-back-up.
- Voer minimaal ieder kwartaal een dry-run uit.
- Test periodiek een echte restore in een geïsoleerde Docker-database, nooit rechtstreeks als repetitie op productie.

Gebruik voor een geïsoleerde database `BACKUP_FILE=/pad/back-up.json DATABASE_URL=postgresql://.../huishouden_rehearsal npm run backup:rehearse`. Het script weigert databases waarvan de URL niet herkenbaar `rehearsal` of `test` bevat.

De pagina `Exporteren` toont wanneer de laatste back-up, dry-run en echte restore zijn geregistreerd. Het auditlog beschrijft deze gebeurtenissen in gewone taal.

## Offline cache

Een offline, alleen-lezen cache is onderzocht maar nog niet geactiveerd. Zonder versleutelde opslag en een betrouwbare wisstrategie zou een service-worker financiële bedragen op gedeelde apparaten kunnen achterlaten. De huidige veilige keuze is daarom `Cache-Control: no-store` voor financiële routes.
