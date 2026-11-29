# Architectuur

Huishouden is een Next.js-webapplicatie met TypeScript, React en PostgreSQL. De financiële gegevens behoren tot één gedeelde huishoudadministratie. Rollen regelen toegang tot die administratie; het product biedt geen afzonderlijke administratie per aangemelde gebruiker.

## Applicatielagen

| Laag | Locatie | Verantwoordelijkheid |
| --- | --- | --- |
| Schermen en HTTP-routes | `src/app` | Navigatie, formulieren, import en export |
| Componenten | `src/components` | Herbruikbare interface en interactie |
| Financieel domein | `src/modules/finance` | Parsing, categorisering en berekeningen |
| Toegang | `src/modules/auth` | Accounts, sessies, rollen en tweefactorauthenticatie |
| Databaseverbinding | `src/server/db` | Verplichte omgevingsconfiguratie en connection pool |
| Schema en migraties | `infra/sql/migrations` | Tabellen en incrementele schemawijzigingen |
| Beheer | `scripts` | Installatie, controles, release en herstel |

De interface volgt de Oceanco-huisstijl. Kleuren zijn tokens in `src/app/globals.css`, typografie en schil staan in `src/app/house-style.css`, en iedere pagina begint met `PageHeader` met optionele kerncijfers (`StatsStrip`). Zie [ontwerp en huisstijl](ontwerp-en-huisstijl.md).

UI-componenten bevatten geen SQL. De repository voert databasebewerkingen uit; domeinfuncties maken financiële berekeningen controleerbaar en testbaar. Geldbedragen worden in PostgreSQL als numerieke waarden opgeslagen.

## Gegevensmodel

Rekeningen bevatten standen en peildata. Transacties verwijzen naar een rekening en eventueel een categorie en import. Rekeningnotaties verbinden bankbestanden met bestaande rekeningen. Vaste lasten en inkomstenplanning voeden de vooruitblik. Statussen van rapportagecontrolepunten veranderen geen financiële gegevens.

Categorieën hebben twee niveaus: een hoofdgroep (rij zonder `parent`) en subcategorieën die via `parent` naar de naam van die hoofdgroep verwijzen. De standaardindeling in `src/modules/finance/default-categories.ts` en `market-mapping.ts` kent 13 hoofdgroepen: Inkomen, Wonen, Energie & water, Verzekeringen, Telefoon & abonnementen, Vervoer, Boodschappen & huishouden, Kleding & verzorging, Kinderen, Vrije tijd, Zorg, Giften & overig en Financiën. Seed, bankimport, het opnieuw toepassen van regels en het mappingpreset voegen alleen ontbrekende standaardcategorieën toe (`on conflict (id) do nothing`): naam, hoofdgroep, type en archivering van bestaande categorieën blijven zoals het huishouden ze heeft ingesteld. De seed voegt ook alleen ontbrekende standaardregels toe en nooit voor een gearchiveerde categorie. Categorieën waar de code zelf naar schrijft (`intern`, `sparen`, `potje-opname`, `bankkosten`, en de vangnetten `overig` en `overig-inkomen`) kunnen niet worden gearchiveerd.

Categorisatieregels kunnen een optionele bedraggrens hebben (`min_amount`, `max_amount`, migratie `049_rule_amount_range.sql`). De grens geldt voor de absolute waarde van het bedrag en is inclusief; een regel met grens matcht alleen als |bedrag| erbinnen valt. Actieve regels worden na elkaar toegepast en een latere regel overschrijft een eerdere, dus de meest specifieke komt als laatste: `order by (min_amount is not null or max_amount is not null), length(pattern), created_at, id` (`RULE_APPLICATION_ORDER_SQL` in `src/modules/finance/rule-amount-range.ts`). Een regel met grens wint daardoor van een regel zonder grens. Handmatig gekozen categorieën worden nooit door een regel overschreven. Voorbeeld: bijschrijvingen van de eigen onderneming tussen € 4.000 en € 5.500 zijn `inkomsten-onderneming` (salaris), elk ander bedrag is `onderneming-extra`. `onderneming-extra` telt nooit als structureel inkomen in de inkomensherkenning (`NON_STRUCTURAL_INCOME_CATEGORY_IDS`).

Bestaande tabellen voor virtuele spaarpotten blijven beschikbaar voor compatibiliteit. De budgettabellen (`budgets`, `annual_budgets`, `hidden_budget_items`) zijn met migratie `047_drop_budgets.sql` verwijderd, samen met rapportstatussen van vervallen budgetsignalen. De primaire spaarweergave en rapportagetotalen volgen rekeningstanden en transacties.

## Bankimport

Een upload wordt tijdelijk als preview vastgelegd. De toepassing herkent het formaat en telt bekende transacties. Na bevestiging verwerkt de server de bestanden binnen databasetransacties. Bestand- en transactiefingerprints beschermen tegen duplicaten. Een PostgreSQL advisory lock voorkomt gelijktijdige bankimportverwerking. Als niets nieuws is toegevoegd, vervalt de zware nacontrole.

Na nieuwe transacties worden overboekingen, categorisering en afgeleide gegevens gecontroleerd. Een historische match (zelfde tegenrekening of tegenpartij als eerder gecategoriseerde transacties) wordt niet toegepast als de tegenrekening een IBAN of rekeningnotatie van een eigen rekening is (`src/modules/finance/historical-match.ts`); zo'n overboeking blijft open voor de interne-overboekingenlogica. Een import met meerdere bestanden gebruikt afzonderlijke databasetransacties per bestand; de volledige upload is geen alles-of-niets-transactie.

## Berekeningen en exports

Vandaag, planning en scenario’s gebruiken expliciete feiten en schattingen. Het [rekencontract](financieel-rekencontract-v1.md) bepaalt de formules, afronding en inkomenshorizon. Het [CSV-contract](csv-productcontract-v1.md) koppelt exports aan dezelfde schermmodellen, filters en sortering.

## Toegang en gegevensbescherming

Sessies worden aan de serverkant gecontroleerd. De rollen eigenaar, beheerder en alleen-lezen gebruiker hebben verschillende bevoegdheden. Gevoelige routes gebruiken no-store-headers. Geheimen worden uitsluitend via privéconfiguratie aangeleverd. Zie [veiligheid en privacy](veiligheid-en-privacy.md).
