# CSV-productcontract 1.1

Status: normatief voor resultaat- en selectie-exports. Het JSON-back-upformaat heeft een eigen schemaversie en valt niet onder dit kolomcontract.

## Algemene regels

- Codering: UTF-8 met BOM en `sep=;` voor Nederlandse Excel.
- Datums: `YYYY-MM-DD`; exporttijd: ISO 8601.
- Bedragen zijn onopgemaakte numerieke waarden met een decimale komma in het CSV-bestand.
- Tekst die Excel als formule kan uitvoeren krijgt veilig een apostrofvoorvoegsel.
- Iedere nieuwe CSV bevat `csv_product_version`, `calculation_contract`, `report_type`, `exported_at`, `as_of` en de gebruikte filters of horizon.
- `estimated`, `confidence` en `source` onderscheiden feiten, berekeningen en schattingen.
- Nieuwe optionele kolommen mogen achteraan worden toegevoegd binnen versie 1.x. Een verwijdering, naamswijziging of betekeniswijziging vereist een nieuwe hoofdversie.

## Exporttypen

| Rapporttype | Route | Betekenis |
| --- | --- | --- |
| `filtered_transactions` | `/api/export/transactions` | Alle transacties die voldoen aan de actieve filters, in exact de actieve serversortering. |
| `today_calculation` | `/api/export/today` | De volledige reconciliatie van bankstand naar Veilig te besteden. |
| `forward_schedule` | `/api/export/forward` | Beheerde en geschatte inkomsten en vaste lasten met datum, frequentie en zekerheid. |
| `wealth_overview` | `/api/export/wealth` | Netto vermogen en alle onderliggende rekeningstanden, typen, peildata en kwaliteitskenmerken. |
| maand/kwartaal/jaar | `/api/export/report` | Bestaande historische rapportexport, nu eveneens voorzien van CSV-productversie. |

De bestaande volledige transactie-CSV via `/api/export?format=csv` blijft beschikbaar. Die export is een volledige databronexport; de gefilterde export hoort bij de transactiewerkruimte.

## Gefilterde transacties

Filters omvatten zoektekst, periode, rekening, tegenrekening, categorie, soort, bedraggrenzen, reviewstand en sortering. Paginanummer en paginagrootte tellen niet mee: de CSV bevat de volledige selectie.

Kolommen: `date`, `account`, `account_iban`, `counterparty`, `counter_account`, `description`, `amount`, `category`, `kind`, `pattern`, `confidence`, `evidence_periods`, `estimated`, `source_file`, `source`.

## Reconciliatie Vandaag

De som is exact (rekencontract 3.3.0); alleen de regels `addition` en `deduction` tellen op tot `result`:

```text
  Inkomsten deze cyclus                         (addition)
− Vaste lasten                                  (deduction)
− Reserveringen                                 (deduction)
− Dagelijkse uitgaven                           (deduction)
= Over van je inkomen                           (subtotal)
− Beperkt door laagste saldo op [datum]         (deduction, 0 als het niet beperkt)
− Onzekerheidsbuffer                            (deduction)
= Veilig te besteden of Tekort                  (result)
```

Het saldo op de betaalrekeningen ("Op je betaalrekeningen (buffer, telt niet mee)") en het laagste punt staan als `info`-regels in de export en tellen niet mee. Een verschil groter dan €0,01 tussen scherm en CSV blokkeert een release.

## Vermogen

De export bevat dezelfde samenvatting als het scherm: direct beschikbaar, gereserveerd, lange termijn, schulden en netto vermogen. Iedere rekeningregel vermeldt type, groep, saldo, peildatum, saldobron, kwaliteitsstatus, saldoverschil, laatste import en laatste transactie. Schulden worden als negatieve rekeningstand opgenomen; interne overboekingen veranderen het netto totaal niet.

## Rekencontract 3.3.0

Sinds 3.3.0 `# calculation_contract;3.3.0`. Kolommen blijven gelijk; de Vandaag-CSV rekent ongewijzigd. In de rapport-CSV en de jaartabel-CSV tellen inkomsten en uitgaven netto per categoriesoort (zie het rekencontract, "Inkomsten en uitgaven in de maandreeks"): retouren en tikkies verlagen de uitgave in hun eigen soort, terugstortingen verlagen het inkomen. Het rapportblok "Andere bijschrijvingen" heet nu "Overige inkomsten" en bevat alleen inkomstencategorieën buiten salaris/onderneming/uitkering plus bijschrijvingen zonder categorie. Een regel kan daardoor negatief zijn. De jaartabel-CSV heeft onder Inkomsten zo nodig een regel "Zonder categorie"; de subregels tellen exact op tot "Inkomsten". "Onder aan de streep" is in de rapport-CSV nu Inkomsten + Overige inkomsten − Gewone uitgaven (vóór sparen en beleggen); het oude bedrag na sparen en beleggen staat in de nieuwe samenvattingsregel "Na sparen en beleggen". Nieuw zijn ook de samenvattingsregel en het blok "Uit beleggingen" (positieve bedragen in `beleggen`). In de jaartabel-CSV staat onder Sparen & beleggen zo nodig "Uit beleggen".

## Rekencontract 3.2.0

Sinds 3.2.0 `# calculation_contract;3.2.0`. Kolommen en regels blijven gelijk. De regel "Dagelijkse uitgaven" bevat de seizoensfactor per dag; heeft een maand in de cyclus een factor ≠ 1, dan vermeldt de filtersregel `seasonal=<YYYY-MM>:<factor>` (meerdere maanden met komma's). `daily_rate` blijft het gewone tempo zonder factor. In de Vooruit-CSV bevat de wekelijkse regel "Dagelijkse uitgaven (geschat)" de som van de dagbedragen inclusief factor.

## Rekencontract 3.1.0

Sinds 3.1.0 `# calculation_contract;3.1.0`. De Vandaag-CSV bevat de optelbrug over de cyclus [peildatum, horizon) — posten op de horizondatum horen bij de volgende cyclus (zie Reconciliatie Vandaag): `addition`, `deduction`, `subtotal`, `result`, `per_day` en de informatieregels `info` (saldo betaalrekeningen, laagste punt). De filtersregel vermeldt daarnaast `limited_by` (`income` of `low_point`).

## Rekencontract 3.0.0

Financiële metadata gebruikte vanaf 3.0.0 `# calculation_contract;3.0.0`. Kolommen en volgorde blijven gelijk (productcontract 1.1). De Vandaag-CSV (`today_calculation`) bevat de optelbrug tot het laagste punt: `balance` (saldo betaalrekeningen), `addition` (verwachte inkomsten), `deduction` (vaste lasten, reserveringen, dagelijkse uitgaven), `low_point`, `deduction` (onzekerheidsbuffer), `result` (Veilig te besteden of Tekort) en `per_day`. De filtersregel vermeldt `horizon`, `reason`, `low_point` en `daily_rate`. De Vooruit-CSV bevat de wekelijkse regel "Dagelijkse uitgaven (geschat)" met frequentie `wekelijks` en bron `variable:daily-spending`.

## Rekencontract 2.0.0 en versie 1.1

Financiële metadata gebruikt rekencontract 2.0.0. De kolommen blijven gelijk. De bron voor verwachte uitgaven in Vandaag heet `spending_history`: het historische uitgaventempo, zonder budgetten.

Verschil met versie 1.0: de bronwaarde `budgets_and_spending_history` is `spending_history` geworden en de metadataregel `# budget_history_adjustment` vervalt, omdat budgetten uit het product zijn verwijderd. Kolommen en hun volgorde zijn ongewijzigd; daarom is dit een kleine versieverhoging.
