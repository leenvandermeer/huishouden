# Financieel rekencontract 3.3.0

Status: normatief voor Vandaag, rapportages en nieuwe resultaat-exports. Tijdzone: `Europe/Amsterdam`.

Dit document beschrijft wat de financiële begrippen betekenen en hoe bedragen reproduceerbaar worden berekend. De uitvoerbare constanten en formule staan in `src/modules/finance/financial-contract.ts`; de gedeelde dagprojectie staat in `src/modules/finance/cashflow-projection.ts` (`projectCashflow`). Vandaag, Planning, Scenario, Vier antwoorden en de exports gebruiken die ene motor met dezelfde bronnen (`collectForecastSources` in de repository).

## Wijzigingen in 3.3.0: inkomsten en uitgaven netto per categoriesoort

Aanleiding: in productie toonde de jaartabel voor januari 2026 "Inkomsten € 11.760,69", terwijl de inkomstencategorieën samen € 10.796,16 waren. Het verschil (€ 964,53) waren retouren, tikkies en refunds in uitgavecategorieën en de bruto Vdmeer-bijschrijvingen zonder aftrek van terugstortingen. Tot en met 3.2.0 was inkomen "alle positieve bedragen" en uitgaven "alle negatieve bedragen", beide bruto. Daardoor waren Inkomsten en Totaal uitgaven allebei te hoog; Onder aan de streep klopte wel.

### Inkomsten en uitgaven in de maandreeks

Eén definitie (`src/modules/finance/monthly-result.ts`: `resultBucket` in TypeScript, `resultBucketSql`/`monthlyResultColumnsSql` in SQL) voor Vandaag-signalen, Vier antwoorden, Trends, de jaartabel, het Maandrapport, de rapport-CSV, de transactielijst en de rekeningpagina's. Elke transactie valt in precies één bak of telt niet mee:

| Transactie | Bak |
| --- | --- |
| Soort `interne_overboeking` of met `internal_transfer_group` | telt niet mee |
| Categorie sparen, banksparen, potje-opname, ontsparen, beleggen (`NON_SPENDING_CATEGORY_IDS`) | telt niet mee (aparte spaar-/vermogensstroom) |
| Categorie van soort `inkomen` (positief én negatief) | inkomen |
| Zonder categorie, bedrag > 0 | inkomen ("Zonder categorie") |
| Categorie van soort `vaste_last` | vaste lasten |
| Categorie van soort `reservering` | reserveringen |
| Categorie van soort `variabele_uitgave` (of een andere soort) | variabele uitgaven |
| Zonder categorie, bedrag < 0 | variabele uitgaven |

```text
Inkomsten            = Σ bedrag in de bak inkomen
Uitgaven per soort   = −Σ bedrag in de bak van die soort
Totaal uitgaven      = vaste lasten + variabele uitgaven + reserveringen
Onder aan de streep  = Inkomsten − Totaal uitgaven                       (result)
Na sparen/beleggen   = Onder aan de streep − naar sparen + uit sparen/buffer
                       − beleggen + uit beleggen                         (spendableNet)
Eenmalig             = hetzelfde, beperkt tot posten met coalesce(one_off_override, one_off_auto)
```

- De categoriesoort beslist, niet de soort op de transactie.
- Een retour, tikkie of refund (bedrag > 0) in een uitgavecategorie is geen inkomen. Hij verlaagt de uitgave in de soort van zijn categorie. Een uitgave kan in een maand daardoor negatief zijn.
- Een terugstorting (bedrag < 0) in een inkomstencategorie is geen uitgave. Hij verlaagt het inkomen. Voor de onderneming verrekent de maandsplitsing (Onderneming-uitkering) dat al met de uitkering van die maand.
- Inkomsten − Totaal uitgaven is de som van alle meetellende bedragen, dus precies wat de bruto-definitie ook als verschil gaf (Inkomsten en Totaal uitgaven worden met hetzelfde bedrag lager).
- "Onder aan de streep" is in de jaartabel, het Maandrapport, de rapport-CSV en de Inzicht-grafiek nu Inkomsten − Totaal uitgaven (`result`), vóór sparen en beleggen. Tot en met 3.2.0 toonde de jaartabel en het Maandrapport daar het resultaat ná sparen en beleggen (`spendableNet`). Dat bedrag staat nu in de rapport-CSV als "Na sparen en beleggen" en blijft de basis van "Over/Tekort" op Inzicht en van Vier antwoorden.
- Beleggen is symmetrisch met sparen: positieve bedragen in `beleggen` (verkoop of retour uit beleggingen) heten "Uit beleggen" (`investmentWithdrawals`). Ze zijn geen inkomen en geen uitgave, en tellen mee in `spendableNet`. Tot en met 3.2.0 vielen ze uit alle totalen weg; `spendableNet` is daardoor alleen in maanden met zo'n post hoger dan in 3.2.0. Het Maandrapport toont bij Gespaard het netto belegde bedrag (beleggen − uit beleggen).
- Nieuw ten opzichte van 3.2.0 is ook dat een transactie met een `internal_transfer_group` die geen spaar- of beleggingsbeweging is, niet meer meetelt (in de data van 29-11-2026 kwam dat niet voor).
- Jaartabel: de subregels onder Inkomsten (per inkomstencategorie, netto, met Onderneming en Onderneming extra uit de maandsplitsing, plus "Zonder categorie" als die niet nul is) tellen per maand exact op tot Inkomsten. Vaste lasten, Variabele uitgaven en Reserveringen komen uit dezelfde maandreeks en tellen exact op tot Totaal uitgaven (`checkYearMatrix`).
- Maandrapport: "Inkomsten", "Uitgaven" en "Onder aan de streep" zijn voor dezelfde maand gelijk aan de jaartabel. Het rapport rekent alleen met transacties van actieve (niet gearchiveerde) rekeningen, net als Inzicht. In de rapport-CSV heet "Andere bijschrijvingen" nu "Overige inkomsten".
- Niet gewijzigd: Veilig te besteden, de horizon en het uitgaventempo. Het tempo gebruikt nog steeds de negatieve bedragen (bruto) per categorie.
- Controle: `npm run reports:reconcile` (alleen-lezen) rekent per maand van het lopende jaar met losse SQL op `transactions` en `categories` en vergelijkt dat met Inzicht, de jaartabel en het Maandrapport. Een verschil groter dan €0,01 laat het commando falen. Informatief (geen fout) toont het per maand ook: Δ saldo betaalrekeningen = Onder aan de streep − netto naar sparen/beleggen + overige (interne overboekingen tussen eigen rekeningen, inkomsten of uitgaven op spaarrekeningen en dergelijke).

Voorbeeld (testgeval): salaris 2.900, Vdmeer +7.000 en −1.000 terug, tikkie +40 in horeca, horeca −200, retour +50 in kleding, kleding −150.

```text
                    3.2.0 (bruto)          3.3.0 (netto)
Inkomsten           2.900 + 7.000 + 40     2.900 + 6.000 = 8.900
                    + 50 = 9.990
Variabele uitgaven  200 + 150 = 350        (200 − 40) + (150 − 50) = 260
Totaal uitgaven     1.000 + 350 = 1.350    260
                    (terugstorting als uitgave)
Inkomsten − uitgaven 8.640                 8.640
```

## Wijzigingen in 3.2.0: seizoensfactor op het uitgaventempo

Het tempo `r` blijft de mediaan van de maandtotalen (3.1.0). Elke geprojecteerde dag krijgt daarbovenop de seizoensfactor van zijn kalendermaand:

```text
factor(M) = totaal(M − 12 maanden) / gemiddelde(volledige maanden in de 6 maanden vóór M − 12)
factor(M) = begrensd tot [0,8; 1,4], afgerond op twee decimalen
tempo op dag d = r × factor(maand van d)      — afgerond op de cent per dag
```

- Voorbeeld: december vorig jaar was 27% hoger dan het gemiddelde van juni–november vorig jaar → factor 1,27; een dag in december telt `r × 1,27`, een dag in januari `r × factor(januari)`.
- Alleen als de maand vorig jaar volledig gedekt is, met dezelfde dekkingsregels als het tempo (`resolveSpendingCoverage`: maanden na de meest recente eerste maand van de gedekte betaalrekeningen), en minstens 3 van de 6 basismaanden gedekt zijn. Anders is de factor 1. Zonder gedekte betaalrekening is de factor altijd 1.
- Uitgesloten zoals bij het tempo: eenmalige posten, sparen, banksparen, beleggen, potje-opname, ontsparen, interne overboekingen en transacties zonder categorie.
- De factor geldt voor de verwachte dagelijkse uitgaven in de brug, de dagprojectie (laagste punt, Geldroute), de wekelijkse regel in Planning en Scenario. `r` zelf (het "gewone tempo") verandert niet.
- In de brug staat bij "Dagelijkse uitgaven" een korte regel per maand in de cyclus met factor ≠ 1, bijvoorbeeld "December: +27% t.o.v. normaal (vorig jaar)". De filtersregel van de Vandaag-CSV vermeldt dan `seasonal=2026-12:1.27`.
- Code: `estimateSeasonalFactors` in `forecast-variable-expenses.ts`, toegepast in `projectCashflow` (`seasonalFactors`). De transactiehistorie voor de projectie loopt daarom 18 maanden terug.

## Wijzigingen in 3.1.0

Aanleiding: op 29-11-2026 toonde Vandaag "Veilig te besteden € 1.623,40" terwijl het inkomen van die maand de uitgaven niet dekte. Het bedrag kwam uit het huidige saldo (buffer), niet uit wat er van het inkomen overbleef. Twee wijzigingen:

### 1. Uitgaventempo: mediaan van de maandtotalen

```text
r = mediaan( totale variabele uitgaven per maand, laatste 6 volledige maanden ) / (365,25 / 12)
```

- Uitgesloten: sparen, banksparen, beleggen, potje-opname, ontsparen (`NON_SPENDING_CATEGORY_IDS`), interne overboekingen, `internal_transfer_group` en eenmalige posten.
- De som van de medianen per categorie (3.0.0) onderschat stelselmatig bij categorieën die niet elke maand voorkomen: drie categorieën die elk in twee van de zes maanden € 600 kosten, geven per categorie een mediaan van € 0, terwijl je elke maand € 600 uitgeeft.
- Met 1–2 maanden historie tellen die maanden en komt er 10% extra buffer bij (ongewijzigd).
- De dagtempo's per categorie blijven bestaan voor de temposignalen op Vandaag ("Webwinkels gaat sneller dan normaal"); de projectie gebruikt het totaal.
- Voorbeeld (productiedata mei–okt 2026): 5.146, 4.649, 7.002, 4.037, 3.688, 5.763 → mediaan **€ 4.897,50** per maand (3.0.0 gaf € 4.156).

### 2. Het huidige saldo is buffer, geen bestedingsruimte

```text
veilig   = min( Bpre(H) − S₀ , laagste punt ) − onzekerheidsbuffer
per dag  = max(veilig, 0) / dagen(asOf, H)   — bij een tekort: geen bedrag
```

- De cyclus is **[asOf, H)**: posten op de horizondatum zelf (uitgaven én inkomsten, waaronder het tweede ankerinkomen) horen bij de volgende cyclus. `Bpre(H)` = het geprojecteerde saldo aan het eind van dag H − 1. Bij `no_income` en `minimum_days` geldt hetzelfde met H = asOf + 31.
- Het laagste punt wordt bepaald over [asOf, H − 1]. De Geldroute loopt voor de weergave door tot en met H.
- Zo telt een maandelijkse last op de 30e bij peildatum 29-11 en H = 30-12 precies één keer (op 30-11).
- `Bpre(H) − S₀` = **over van je inkomen**: wat je deze cyclus overhoudt na vaste lasten, reserveringen en je gewone tempo.
- Het **laagste punt** bewaakt de liquiditeit: je mag nooit onder nul. Is dat de beperkende factor, dan staat in de brug "Beperkt door laagste saldo op [datum]".
- De uitkomst mag negatief zijn: "Tekort € X t/m [H]" met de uitleg "Je inkomen dekt deze maand je uitgaven niet; je komt € X tekort, dat uit je buffer of spaargeld komt". Wordt het tekort veroorzaakt door het laagste saldo, dan: "Je saldo zakt op [datum] onder nul".
- De onzekerheidsbuffer wordt berekend over dezelfde cyclus.

Optelbrug (exact op de cent, ook in de Vandaag-CSV):

```text
  inkomsten deze cyclus (datum < H)
− vaste lasten en geplande uitgaven (datum < H)
− reserveringen (datum < H)
− dagelijkse uitgaven = r × dagen(asOf, H − 1)
= over van je inkomen                     (= Bpre(H) − S₀)
− beperkt door laagste saldo op L         (= max(over − laagste punt, 0))
− onzekerheidsbuffer
= veilig te besteden

Op je betaalrekeningen (buffer, telt niet mee): S₀   — alleen informatie
```

### Rekenvoorbeeld 3.1 (meldingscasus, testgeval)

Peildatum 29-11-2026, S₀ € 2.378,78; Vdmeer € 5.000 op 30-11 en 30-12 (anker, H = 30-12), € 2.900 op 24-12; vaste lasten € 3.390 verspreid over december; reservering € 400 op 30-11; tempo € 4.898 per maand → r = € 160,92. Cyclus [29-11, 30-12): 30 tempodagen.

- Over van je inkomen: 7.900 − 3.390 − 400 − 30 × 160,92 = **−717,60**. Laagste punt −134,22 op 24-12 (vóór de € 2.900).
- Veilig = min(−717,60; −134,22) − 0 = **tekort € 717,60**, geen bedrag per dag. De € 2.378,78 telt niet mee.
- Variant: r € 120,33 en S₀ € 1.798,25 → over € 500,10, laagste punt € 300 op 24-12 → veilig € 300 (beperkt door laagste saldo).

## Peildatum en horizon (3.0.0)

- **Peildatum** (`asOf`): de Amsterdamse kalenderdatum waarop de prognose wordt gemaakt.
- **Ankerinkomen**: het structurele inkomen (handmatig gepland of herkend) met het hoogste maandequivalent (vierwekelijks × 13/12, kwartaal ÷ 3, jaarlijks ÷ 12).
- **Horizon** `H = min(asOf + 62, max(asOf + 31, tweede voorkomen van het ankerinkomen))`. Reden `income_cycle` (tot het tweede inkomen, eventueel afgekapt op 62 dagen), `minimum_days` (minimaal 31 dagen) of `no_income` (geen structureel inkomen: `asOf + 31`).
- Waarom het tweede voorkomen: het eerstvolgende inkomen is al nodig voor de lasten van de periode daarna. Stoppen bij het eerste inkomen (versie 2.0.0) liet die lasten buiten beeld.
- Is op de peildatum al structureel inkomen geboekt, dan zit dat in de bankstand; het volgende voorkomen telt pas een cyclus later.

## Dagprojectie

Startsaldo `S₀` = stand van de actieve **betaalrekeningen**. Spaar- en beleggingsrekeningen tellen niet mee.

```text
dag 0 (peildatum):   B = S₀ − uitgaven(0) − reserveringen(0); Bpre(0) = B; B += inkomsten(0)
dag d ∈ (asOf, H]:    B(d) = B(d−1) − r × factor(maand van d) − Σuitgaven(d) − Σreserveringen(d)
                      Bpre(d) = B(d)          (vóór de inkomsten van die dag)
                      B(d) += Σinkomsten(d)
```

- `factor` = sinds 3.2.0 de seizoensfactor van de kalendermaand (1 zonder volledige historie; zie Wijzigingen in 3.2.0).
- `r` = sinds 3.1.0 de mediaan van de totale variabele maanduitgaven over de laatste zes volledige maanden gedeeld door 365,25 / 12 (in 3.0.0: de som van de mediane dagtempo's per categorie; zie Uitgaventempo).
- **Uitgaven**: alle herhalingen van vaste lasten binnen H, eenmalig geplande posten (`planned_cash_events`) op hun datum. **Reserveringen**: maandreserveringen van potjes op de laatste dag van iedere maand.
- **Inkomsten**: alle structurele inkomens binnen H plus geplande bijschrijvingen. Bedrag naar zekerheid: handmatig of hoge zekerheid → mediaanbedrag; gemiddelde zekerheid → laagste waargenomen bedrag; lage zekerheid of afwijking → laagste bedrag én twee dagen later.
- Overgeslagen voorkomens (`forecast_event_skips`), genegeerde inkomenskandidaten en herkende bronnen die al handmatig beheerd worden, tellen niet mee (geen dubbeltelling).

## Hoofdformule (3.0.0, vervangen door 3.1.0)

Deze formule gold tot 3.1.0 en staat hier voor de herleidbaarheid van oudere exports.

```text
laagste punt  = min Bpre(d) over d ∈ [asOf, H]   (bij gelijke stand: de vroegste dag)
veilig        = laagste punt − onzekerheidsbuffer (tot de datum van het laagste punt)
per dag       = max(veilig, 0) / dagen(asOf, H)  — bovenop het gewone tempo r; bij een tekort: geen bedrag
```

Optelbrug tot het laagste punt `L` (exact op de cent, ook in de Vandaag-CSV):

```text
saldo nu (betaalrekeningen)
+ inkomsten met datum < L
− vaste lasten en geplande uitgaven met datum ≤ L
− reserveringen met datum ≤ L
− dagelijkse uitgaven = r × dagen(asOf, L)
= laagste punt
− onzekerheidsbuffer
= veilig te besteden
```

De uitkomst wordt **niet** op nul afgekapt. Negatief betekent een tekort; het scherm toont dan "Tekort € |X| vóór [datum]". Een al betaalde (ook eenmalige) uitgave zit in S₀ en krijgt geen extra correctie.

### Rekenvoorbeeld (meldingscasus, testgeval)

Peildatum 29-11-2026, S₀ € 2.236,33, r € 139,53 per dag, vaste lasten € 613,06 maandelijks op de 30e, salaris € 4.300 maandelijks op de 30e (hoge zekerheid), decemberlasten € 2.400 verspreid over 1–5 december.

- Horizon: tweede salaris 30-12-2026 = asOf + 31 → H = 30-12-2026.
- Laagste punt 30-12 (vóór het salaris): 2.236,33 + 4.300 − 3.626,12 − 31 × 139,53 = **−1.415,22**; buffer € 0 → **tekort € 1.415,22**.
- Zonder de decemberlasten: **€ 984,78**, per dag € 31,77 bovenop € 139,53.

Versie 2.0.0 toonde hier "€ 1.483,74 tot inkomen op 30-11": alleen de lasten tot morgen telden, terwijl het salaris van morgen nodig is voor heel december.

## Primaire begrippen

| Begrip | Definitie |
| --- | --- |
| Op je betaalrekeningen (saldo nu) | Actuele bankstand van alle actieve betaalrekeningen op de peildatum. Sinds 3.1.0 buffer: telt niet mee in Veilig te besteden. |
| Verwachte inkomsten | Structurele en geplande inkomsten vóór het laagste punt, naar zekerheid gewogen. |
| Vaste lasten | Alle herhalingen van vaste lasten en geplande uitgaven tot en met het laagste punt. |
| Reserveringen | Maandreserveringen voor potjes tot en met het laagste punt. |
| Dagelijkse uitgaven | r × dagen tot het laagste punt. |
| Onzekerheidsbuffer | Voorzichtige marge voor geschatte datums, inkomen met beperkte zekerheid of een uitgaventempo op korte historie, berekend tot het laagste punt. |
| Laagste punt | Laagste verwachte saldo binnen de horizon, vóór de inkomsten van die dag. |
| Veilig te besteden | Laagste punt min onzekerheidsbuffer. Negatief = tekort. |
| Laagste saldo binnen N dagen (Planning) | Laagste Bpre binnen 30/60/90 dagen; informatief naast Veilig te besteden. |
| Binnengekomen / Inkomsten (historisch) | Sinds 3.3.0: Σ bedragen in inkomstencategorieën (terugstortingen verlagen het) plus bijschrijvingen zonder categorie, exclusief interne overboekingen en sparen/beleggen. Retouren en tikkies in uitgavecategorieën verlagen de uitgaven en zijn geen inkomen. |
| Structurele inkomstenbron | Herhaald of handmatig gepland inkomen dat voor een toekomstige horizon mag worden gebruikt. Een eenmalige bijschrijving wordt nooit een inkomstenbron. |

## Eenmalige grote posten

Een uitgave (bedrag < 0, geen interne overboeking, geen `internal_transfer_group`, geen sparen/beleggen-categorie, niet gekoppeld aan een vaste last of met soort `vaste_last`) is **eenmalig** als:

1. `one_off_override = true`. Een override wint altijd; `false` betekent nooit eenmalig.
2. Of **gefinancierd uit spaargeld**: binnen ±3 dagen een bijschrijving op een betaalrekening uit sparen (categorie potje-opname/ontsparen/sparen, of een interne overboeking vanaf een spaarrekening) van ≥ 80% van het bedrag, en het bedrag is ≥ € 500.
3. Of `|bedrag| ≥ max(€ 1.000, 3 × mediane maanduitgave van de categorie, 0,4 × mediane totale variabele maanduitgave)` over de laatste zes volledige maanden met gegevens vóór de maand van de post, zonder eerdere eenmalige posten.

Een **eenmalige bijschrijving**: geen intern geld of spaargeld, ≥ € 1.000, en óf een niet-structurele categorie, óf ≥ 3 × de mediaan van eerdere bedragen van dezelfde structurele bron (laatste zes volledige maanden).

Opslag: `transactions.one_off_auto` (classificatie, `classifyOneOffTransactions` in `one-off-transactions.ts`) en `transactions.one_off_override` (keuze van de gebruiker; in de back-up). Effectief: `coalesce(one_off_override, one_off_auto)` (SQL-helper `oneOffSql`). De classificatie draait na iedere import, (bulk)hercategorisatie, regelwijziging, wijziging van vaste lasten, override, herstel van een back-up, én bij iedere `npm run db:migrate` (backfill bij deploy; idempotent, schrijft alleen gewijzigde rijen).

| Onderdeel | Eenmalige posten |
| --- | --- |
| Uitgaventempo (mediaan) | Uitgesloten; de maand telt wel mee als historie. |
| Inkomensherkenning en vaste-lastenkandidaten | Uitgesloten. |
| Veilig te besteden | Geen extra correctie: een betaalde post zit al in S₀. |
| Vier antwoorden | Vergelijking op gewone uitgaven (`spendableExpenses − oneOffExpenses`) met de naam van de post ("Exclusief eenmalige uitgave Louwman Brabant € 36.178 (betaald uit spaargeld)."); "overig" = gewone uitgaven − vaste lasten; kwartaal toont de gewone ruimte (zonder eenmalige posten en de spaaropnames die ze financierden). |
| Rapportages en Jaar | Totalen blijven feitelijk. |

## Afgelopen termijnen

Bevat de omschrijving van de meest recente transactie van een vaste last "termijn N van M" (hoofdletterongevoelig), dan:

- N = M: geen volgende termijn tot een nieuwe reeks begint (een nieuwe transactie met termijn 1). Vaste lasten toont "Laatste termijn betaald".
- N < M: hoogstens nog M − N voorkomens in de projectie ("nog 1 termijn").
- Zonder termijntekst verandert er niets.

## Handmatige keuze wint van regels

Een categorie die de gebruiker zelf kiest (`rule_applied` = "Handmatig gecorrigeerd" of "Bulk gecorrigeerd") wordt nooit door een regel of historische match overschreven: niet bij import, niet bij opnieuw toepassen van regels, niet bij het installeren van de marktmapping of het uitsluiten van een rekening. Een regel die de gebruiker zelf aanmaakt ("Voor alle betalingen van …" of op Mappingregels) deelt bestaande transacties wél opnieuw in, behalve handmatig gekozen ones; de transactie waarop de regel is gemaakt krijgt de nieuwe keuze. Predicaat: `notManuallyCategorizedSql` in `category-protection.ts`.

## Zekerheid en onzekerheidsbuffer

Elke prognosebron gebruikt een van deze zichtbare statussen:

| Status | Betekenis |
| --- | --- |
| Zelf ingevuld | Bedrag of datum wordt door de gebruiker beheerd. |
| Sterke schatting | Minimaal vijf bruikbare perioden ondersteunen een voldoende stabiel patroon. |
| Voorlopige schatting | Twee tot vier bruikbare perioden ondersteunen het patroon. |
| Afwijking | De laatste waarneming wijkt bij voldoende historie minstens 40% van de mediaan af. |

De onzekerheidsbuffer is reproduceerbaar:

- 10% van een geschatte vaste last met lage zekerheid;
- 5% van een geschatte vaste last met gemiddelde zekerheid;
- nul voor hoge zekerheid of een zelf ingevulde datum;
- daarnaast twee dagen verwachte uitgaven bij lage inkomenszekerheid of status `Afwijking`, één dag bij gemiddelde zekerheid en nul bij hoge zekerheid;
- daarnaast 10% van de verwachte uitgaven als het uitgaventempo op minder dan drie afgeronde maanden historie berust (zie hieronder);
- inkomenszekerheid wordt laag zodra het verschil tussen minimum en maximum minstens 40% van de mediaan is, of de laatste waarneming bij voldoende historie minstens 40% afwijkt. Meer waarnemingen nemen deze bedragsonzekerheid niet weg;
- dit is een reproduceerbare voorzichtigheidsmarge, geen gekalibreerde voorspelling van betaalvertraging. Een handmatig beheerde bron blijft zelf ingevuld.

De buffer is een aftrekpost in de berekening en wordt apart getoond. Zij wordt dus niet verborgen in een ander bedrag.

## Verwachte uitgaven uit het uitgaventempo

Sinds 3.0.0 sluit het tempo naast interne overboekingen ook sparen, beleggen, potje-opname, ontsparen en eenmalige posten uit; ook `reservering`-categorieën als sparen en beleggen tellen niet meer mee. Sinds 3.1.0 geldt dat ook voor `banksparen`, en is het tempo de mediaan van de maandtotalen (zie Wijzigingen in 3.1.0); de per-categoriebeschrijving hieronder geldt voor de temposignalen.

Per actieve categorie van type `variabele_uitgave` of `reservering`:

```text
dagtempo in maand M = werkelijke uitgaven in M / dagen in M
verwacht dagtempo   = mediaan(dagtempo over de laatste zes afgeronde kalendermaanden)
verwacht voor periode = Σ per categorie: verwacht dagtempo × dagen van peildatum tot horizon
```

- Alleen afgeronde kalendermaanden vóór de maand van de peildatum tellen mee, maximaal de zes vorige maanden. Uitgaven in de lopende maand veranderen de verwachting niet.
- De eerste waargenomen maand van een rekening wordt als mogelijk onvolledig behandeld. De dekking (welke maanden bruikbaar zijn) wordt alleen bepaald door eigen, actieve betaalrekeningen (type betaalrekening, `own_account`, niet gearchiveerd, niet `excluded_from_import`) die na hun eerste maand al minstens één volledige maand historie hebben. Alleen maanden na de meest recente eerste maand van díe rekeningen zijn bruikbaar (`resolveSpendingCoverage`). Dit is een conservatieve datadekkingsregel, geen bewijs van volledige imports.
- Een rekening zonder volledige maand (bijvoorbeeld een nieuwe rekening met alleen transacties van deze maand) verschuift de dekking niet; haar transacties tellen wel mee in de maandtotalen van de gedekte maanden. Spaar- en beleggingsrekeningen bepalen de dekking nooit. (Tot en met 3.1.0 telde de laatste eerste maand over alle rekeningen; een nieuwe rekening zette het tempo dan op 0 zonder buffer.)
- Is er geen enkele gedekte betaalrekening, dan geldt het korte-historiegedrag: de (onvolledige) maanden van de betaalrekeningen tellen, of, zonder eerdere maand, de uitgaven van deze maand tot nu per verstreken dag; altijd met de extra onzekerheidsbuffer. Het tempo valt dan niet stil naar 0.
- Maanden zonder uitgaven binnen deze periode tellen als nul. Interne overboekingen en gekoppelde interne transacties tellen niet mee.
- Uitgaven zonder categorie tellen niet mee in het historische tempo.
- De periode loopt door tot de horizon, ook over de maandgrens; de inkomensdag zelf telt niet mee.
- Zijn er minder dan drie bruikbare maanden, dan gebruikt de berekening de beschikbare één of twee maanden. Het tempo wordt dus niet op nul gezet zolang er data is. De onzekerheidsbuffer krijgt dan 10% van de verwachte uitgaven extra (lagere zekerheid).
- Zonder enige bruikbare historie is de verwachting nul.
- Dit is een verwachting, geen reeds gemaakte uitgave of expliciete reservering.
- Budgetten bestaan sinds versie 2.0.0 niet meer en spelen geen rol in de berekening.

## Categoriecontract

| Geldstroom | Categorieën | Historisch resultaat | Toekomstige horizon |
| --- | --- | --- | --- |
| Salaris | `salaris` | Inkomen | Ja |
| Onderneming | `inkomsten-onderneming` | Inkomen | Ja |
| Uitkering/toeslag | `uitkering-toeslagen` | Inkomen | Ja |
| Overig of incidenteel inkomen | onder andere `overig-inkomen` | Inkomen | Nee, tenzij handmatig gepland |
| Sparen/opname | `sparen`, `potje-opname`, `ontsparen` | Aparte spaarstroom | Nee |
| Beleggen | `beleggen` | Aparte vermogensstroom | Nee |
| Interne overboeking | soort `interne_overboeking` | Geen inkomen of uitgave op huishoudniveau | Nee |

Bij maandelijkse, kwartaal- en jaarbronnen worden betalingen van dezelfde bron binnen één kalendermaand opgeteld. Bij een herkend vierwekelijks ritme worden bedragen per betaaldag opgeteld, zodat twee betalingen in dezelfde maand niet samen één termijn worden. De bedragsschatting is de mediaan van maximaal zes recente betalingsperioden. Toekomstige waarnemingen tellen niet mee op een eerdere peildatum. Bronnen blijven onderling gescheiden. Daardoor worden salaris en ondernemingsinkomen niet tot één gemiddeld salaris vermengd.

## Onderneming-uitkering

De eigenaar keert zichzelf uit vanuit zijn onderneming, meestal als één bedrag per maand (bijvoorbeeld € 7.000 = € 5.500 salaris + € 1.500 extra). Een bedraggrens per transactie werkt daarvoor niet; de verdeling gebeurt per kalendermaand (`splitBusinessIncomeByMonth` in `src/modules/finance/business-income.ts`):

```text
netto      = Σ inkomsten-onderneming in de maand (inclusief negatieve terugstortingen)
salaris    = min(max(netto, 0), plafond)
extraBoven = max(0, netto − plafond)
extra      = extraBoven + Σ onderneming-extra in de maand
```

- Het plafond is de instelling **Salaris uit onderneming per maand (max.)** op Instellingen (`app_settings.business_salary_cap`, migratie 050), standaard € 5.500.
- Transacties die expliciet in `onderneming-extra` staan, tellen altijd als extra en niet mee voor het plafond.
- Een negatief netto geeft salaris 0 en extra 0; het tekort blijft als één negatieve ondernemingsboeking zichtbaar, zodat totalen niet veranderen.
- Rapportages (categorie-/inkomstenweergave), de rapport-CSV en Inzicht (categoriereeks en jaartabel) tonen per maand "Onderneming" (salaris) en "Onderneming extra" (extra). Kwartaal en jaar zijn de som van de maanden. Totalen blijven gelijk; alleen de verdeling over de twee regels verandert. Terugstortingen worden met de uitkering van die maand verrekend.
- Prognose: bij een afgeleide inkomensbron (`inferRecurringIncomes`) telt het ondernemingsdeel per voorkomen (maand) voor maximaal het plafond. Handmatig geplande inkomsten blijven zoals ze zijn ingevoerd. `onderneming-extra` is nooit structureel inkomen.
- Categorisatie: bijschrijvingen van de onderneming gaan via de gewone regels naar `inkomsten-onderneming`; er worden geen regels met bedraggrens voor geseed.

## Voorbeelden (2.0.0)

De voorbeelden hieronder beschrijven de horizon van 2.0.0 (tot het eerstvolgende inkomen). Voor 3.0.0 geldt het rekenvoorbeeld onder Hoofdformule (3.0.0).

Alle namen, datums en bedragen hieronder zijn fictieve rekenvoorbeelden.

### 1. Bijna aan het einde van de maand

Gegevens op 21 september 2026 voor één variabele categorie:

```text
Dagtempo maart t/m augustus      € 48, € 50, € 52, € 49, € 51, € 60
Mediaan dagtempo                                        € 50,50
Dagen tot volgend inkomen                                     3
Verwacht vóór inkomen: 50,50 × 3                       € 151,50
```

Hoeveel er in september al is uitgegeven, verandert deze verwachting niet.

### 2. Reconciliatie van Vandaag

```text
Op betaalrekeningen                     € 800,00
Vaste lasten vóór inkomen             − € 100,00
Verwachte uitgaven vóór inkomen       − € 150,00
Bewuste reserveringen                   − € 0,00
Onzekerheidsbuffer                      − € 0,00
Veilig te besteden                       € 550,00
```

De zichtbare onderdelen en de CSV-uitvoer moeten exact op €550,00 uitkomen.

### 3. Meerdere inkomstenbronnen

- Werkgever Voorbeeld wordt op 24 september verwacht.
- Onderneming Voorbeeld wordt rond 30 september verwacht.
- Op 21 september is 24 september de horizon.
- Na verwerking van het salaris kan Onderneming Voorbeeld automatisch de eerstvolgende bron worden.
- Losse incidentele bijschrijvingen, zoals een betaalverzoek, mogen deze volgorde niet overnemen.

### 4. Vierwekelijks patroon

Drie betalingen van €1.000 op 2 januari, 30 januari en 27 februari geven een termijnbedrag van €1.000, niet een mediaan maandbedrag van €1.500. Een bevestigde vierwekelijkse betaling schuift steeds exact 28 dagen op, ook in een weekend. Zij wordt niet behandeld als een kalendermaand en wordt op jaarbasis als dertien termijnen gerekend.

### 5. Geen bekende inkomensdatum

Op 20 februari 2024 zonder herkenbaar volgend inkomen is de horizon 29 februari 2024. De interface markeert de planning als onvolledig; zij verzint geen salarisdatum.

### 6. Korte historie

Op 21 september zijn alleen juli en augustus bruikbaar, met dagtempo's €20 en €24. De mediaan is €22; voor drie dagen tot inkomen wordt €66 verwacht. Omdat er minder dan drie maanden historie zijn, komt er €6,60 (10%) bij de onzekerheidsbuffer.

## Betaaldatums en saldoraming

- Maand-, kwartaal- en jaarbetalingen worden steeds vanaf hun oorspronkelijke brondatum geprojecteerd. Een korte maand verlaagt de oorspronkelijke betaaldag niet blijvend.
- Bij vaste lasten worden historische dagen eerst naar dezelfde verwachte cyclus geprojecteerd en daarna gemiddeld. Pas de gezamenlijke datum wordt naar een volgende cyclus doorgeschoven als die vóór de peildatum ligt. Een peildatum midden in een betaalvenster mengt zo geen twee maanden.
- Een weekendcorrectie bij kalenderbetalingen gebruikt de historische voorkeur voor werkdagen. De bankspecifieke eerste-werkdagregel corrigeert alleen weekenden, geen feestdagen. Vierwekelijkse betalingen blijven exact 28 dagen volgen.
- De afzonderlijke saldoraming gebruikt actieve rekeningen en ten minste drie afgeronde kalendermaanden. Mogelijk onvolledige startmaanden worden uitgesloten. De actuele maand wordt niet als trainingsmaand gebruikt.
- De saldoraming vergelijkt gemiddelde en mediaan op opeenvolgende historische maandstappen, met telkens uitsluitend eerdere maanden als training. De mediaan wordt pas gekozen bij minstens zes toetsstappen en een minstens 10% lagere gemiddelde absolute fout. Dit is een selectieregel, geen bewijs van betere toekomstige nauwkeurigheid.
- Prognosepunten zijn ramingen voor het einde van de komende zes kalendermaanden. Het restant van de huidige maand telt mee naar rato van de dagen ná de peildatum. Deze tijdsverdeling kan afwijken van echte betaalmomenten; daarvoor dient Vooruit.
- De spreiding is historische steekproefstandaardafwijking maal de wortel van de tijdshorizon in maanden. Zij heeft geen kanspercentage. Historische foutmaten toetsen één maandstap, niet de nauwkeurigheid over zes maanden.
- Ontbrekende, verschillende, toekomstige of meer dan zeven dagen oude saldodatums en ontbrekende transactiehistorie leiden tot zichtbare meldingen. Historische saldi zijn reconstructies uit de huidige stand, geen bewezen historische bankafschriften.

## Verschil met versie 2.0.0

- Horizon tot het tweede voorkomen van het ankerinkomen (31–62 dagen) in plaats van het eerstvolgende inkomen.
- Dagprojectie met alle herhalingen van vaste lasten, alle structurele inkomens binnen H, reserveringen van potjes en geplande posten; veilig = laagste punt − buffer.
- Inkomensbedrag naar zekerheid (mediaan / minimum / minimum en +2 dagen).
- Het tempo sluit sparen, beleggen en eenmalige posten uit.
- Planning rekent het gewone tempo mee (wekelijkse regel "Dagelijkse uitgaven (geschat)") en toont hetzelfde Veilig te besteden als Vandaag.
- `calculateSafeToSpend` geeft `{ safeToSpend, lowPoint, bridge, shortfall }`.

## Verschil met versie 1.2.0

1. Budgetten zijn uit het product verwijderd. Verwachte uitgaven gebruiken alleen nog de mediaan van het historische dagtempo per variabele categorie over de laatste zes afgeronde maanden; er is geen budgettempo en geen afzonderlijke "historische verhoging" meer.
2. Met één of twee maanden historie wordt dat korte tempo gebruikt in plaats van nul, met een extra onzekerheidsbuffer van 10% van de verwachte uitgaven.
3. Het veld `expectedBudgetExpenses` heet nu `expectedVariableExpenses`; `budgetHistoryAdjustment` vervalt.

De hoofdformule voor veilig te besteden blijft gelijk. Omdat de betekenis van een invoercomponent wijzigt, vermelden scherm en exports versie 2.0.0. Exports met 1.2.0 blijven de toenmalige definities volgen.

## Verschil met versie 1.1.0

1. Verwachte variabele uitgaven stopten in 1.1.0 op de eerste dag van de volgende maand en telden alleen categorieën met een budget voor de huidige maand. Zonder maandbudget of bij inkomen na de maandgrens werd de verwachting daardoor (bijna) nul en viel veilig te besteden te hoog uit. In 1.2.0 loopt de raming door tot de horizon, met per maand het eigen budget en het historische mediaantempo als ondergrens.
2. Een gepland inkomen op de peildatum is niet meer de horizon zodra er die dag al structureel inkomen is geboekt.

De hoofdformule voor veilig te besteden blijft gelijk; scherm en exports vermelden versie 1.2.0.

## Verschil met versie 1.0.0

1. Vierwekelijks inkomen wordt per betalingsdag geschat in plaats van per kalendermaand.
2. Onstabiele of afwijkende inkomsten krijgen een voorzichtiger zekerheid en buffer.
3. Verwachte variabele uitgaven worden niet meer begrensd op onbesteed budget; een hoger historisch dagtempo kan de verwachting verhogen.
4. Kalenderprojecties, historische toetsing, maandafsluitingsramingen en datakwaliteitsmeldingen zijn expliciet beschreven.

De hoofdformule voor veilig te besteden blijft gelijk. De betekenis van de invoercomponenten en dus mogelijke uitkomsten veranderen; daarom vermelden scherm en exports versie 1.1.0. Historische exports met 1.0.0 blijven de toenmalige definities volgen.

## Afronding en reconciliatie

- Geldbedragen worden rekenkundig afgerond op twee decimalen.
- Dagen worden als Amsterdamse kalenderdagen behandeld; tijdstippen spelen niet mee.
- Op dezelfde kalenderdag worden uitgaven vóór inkomen verwerkt. Zo wordt een tijdelijk tekort niet verborgen.
- Schermmodel en CSV gebruiken dezelfde berekende waarden, niet twee los gebouwde optelsommen.
- Een verschil groter dan €0,01 tussen schermtotaal en export is een releaseblokkerende fout.

## Exportcontract

- Financiële resultaat-CSV’s vermelden de actuele contractversie (`Rekencontract;3.3.0`, `# calculation_contract`). De Vandaag-CSV bevat de optelbrug tot het laagste punt (`balance`, `addition`, `deduction`, `low_point`, `result`, `per_day`); de bedragen tellen exact op tot het resultaat. Het CSV-productcontract blijft 1.1 (kolommen ongewijzigd).
- De volledige JSON-back-up en transactie-CSV vermelden dezelfde contractversie als metadata, los van de back-up-schemaversie.
- De back-up-schemaversie beschrijft herstelcompatibiliteit; de rekencontractversie beschrijft de betekenis van financiële uitkomsten.
- Een betekeniswijziging vereist een nieuwe contractversie en bijgewerkte voorbeelden en tests.

## Wijzigingsregels

Een volgende versie mag alleen worden ingevoerd wanneer:

1. het verschil met de vorige formule is beschreven;
2. regressietests voor oude en nieuwe randgevallen bestaan;
3. zichtbare labels en CSV-metadata tegelijk worden bijgewerkt;
4. productievalidatie de reconciliatie op echte data controleert.
