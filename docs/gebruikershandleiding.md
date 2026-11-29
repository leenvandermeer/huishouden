# Het huishoudboekje gebruiken

## Beginnen

De hoofdnavigatie staat bovenin: Vandaag, Vermogen, Planning, Vaste lasten, Rapporten, Transacties en Instellingen. Rechtsboven kies je een licht of donker thema, of laat je het thema de systeeminstelling volgen. Op een telefoon staat de navigatie onderaan; onder Meer vind je de overige onderdelen. Iedere pagina toont haar belangrijkste cijfers bovenaan.

Voeg je eigen rekeningen toe of laat ze herkennen bij de eerste bankimport. Kies per rekening het juiste type: betaalrekening, spaarrekening, belegging of schuld. Controleer de bankstand en de datum waarop die geldt.

Een bankbestand bevat vaak maar een deel van de historie. Een bekende bankstand vormt daarom een afzonderlijk anker voor het saldo. Het handmatig corrigeren van de bankstand maakt geen inkomsten- of uitgaventransactie aan.

## Bankbestanden importeren

1. Exporteer transacties bij je bank als CSV, CAMT.053 of MT940.
2. Open **Importeren** en kies één of meerdere bestanden.
3. Controleer de rekening en de aantallen in de preview. **Transacties** is het totaal; **Nieuw** is het nog toe te voegen deel en **Al bekend** het eerder ingelezen deel.
4. Koppel bij een afwijkend CSV-bestand de kolommen voor rekening, datum en bedrag. Een indeling kan worden bewaard voor een volgende upload.
5. Bevestig het opslaan en wacht op het resultaat. De server voorkomt gelijktijdige verwerking van bankimports.
6. Kies daarna een categorie voor transacties zonder categorie en controleer de rekeningstanden.

Een bestand met alleen bekende transacties kan nul nieuwe transacties opleveren. Rekeningen die van import zijn uitgesloten worden afzonderlijk behandeld. Een foutieve import kan bij de laatste imports na bevestiging worden teruggedraaid.

Rekeningnotaties of aliases verbinden verschillende schrijfwijzen van dezelfde rekening. Dubbele rekeningen kunnen worden samengevoegd met behoud van hun transacties.

## Transacties en categorieën

Zoek op omschrijving, tegenpartij of bedrag en filter op periode, categorie (ook "Geen categorie") en type: alles, uitgaven of inkomsten. Onder **Meer filters** filter je op rekening, tegenpartij en minimum- of maximumbedrag. Sorteer door op een kolomkop te klikken.

Alleen transacties zonder categorie vragen aandacht. Een transactie met een categorie, ook een bewust gekozen Overig, is afgehandeld en hoeft niet opnieuw bevestigd te worden. Boven de lijst staat hoeveel transacties nog geen categorie hebben; met **Toon** zie je alleen die transacties, en met **Alle transacties** ga je terug.

De kolom Categorie is zelf het keuzeveld: een nieuwe keuze wordt direct opgeslagen. Vink eerst **Voor alle betalingen van …** aan en kies dan de categorie om er een regel van te maken (die deelt ook eerdere betalingen van die tegenpartij opnieuw in; bij een transactie die al een categorie heeft gebruik je **Regel opslaan**); de herkenningstekst en het zoekbereik worden automatisch gekozen. Regels stel je fijner af onder **Mappingregels**. Bij een transactie zonder categorie kan een voorstel staan; met **Gebruiken** neem je het over. Selecteer meerdere transacties om ze in één keer een categorie te geven. Inkomsten- en uitgavenregels houden rekening met het bedragteken. Een categorie die je zelf kiest, enkel of in bulk, wordt nooit meer door een regel overschreven, ook niet bij een volgende import. Onbekende transacties worden niet automatisch als Overig weggeschreven.

Interne overboekingen worden apart herkend. Overboeken naar sparen is geen consumptieve uitgave en verandert het totale vermogen niet. Bankkosten zijn wel echte kosten.

## Vaste lasten

Controleer voorgestelde vaste lasten voordat je ze accepteert. Beheer bedrag, frequentie en categorie. Een betaling per vier weken kent dertien termijnen per jaar en is niet hetzelfde als een maandbetaling.

## Vandaag, Vooruit en scenario’s

**Vandaag** toont **Veilig te besteden**: wat je nu kunt uitgeven zonder dat je saldo later in de komende periode onder nul komt. De berekening kijkt vooruit tot je *tweede* volgende inkomen (minimaal 31, maximaal 62 dagen), want het eerstvolgende inkomen is al nodig voor de lasten van de maand daarna. Dag voor dag worden vaste lasten, reserveringen voor potjes, geplande posten, je gewone uitgaventempo en je inkomsten verrekend; het bedrag is het laagste verwachte saldo min een kleine onzekerheidsbuffer. Onder het hoofdgetal staat de datum van dat laagste punt. **Per dag** is wat je daarbovenop per dag extra kunt uitgeven, naast je gewone tempo. Is het bedrag negatief, dan staat er **Tekort** met de datum waarvoor het geld ontbreekt. Alleen betaalrekeningen tellen mee, geen spaargeld. Onder **Waarom dit bedrag?** staat de optelsom: saldo nu + inkomsten − vaste lasten − reserveringen − dagelijkse uitgaven − buffer = veilig, met de gebruikte horizon. Onzeker inkomen telt voorzichtig mee (het laagste bedrag, en bij lage zekerheid twee dagen later).

**Planning** gebruikt precies dezelfde berekening en toont hetzelfde Veilig te besteden als Vandaag, met daarnaast het **laagste saldo binnen 30, 60 of 90 dagen**. Je gewone uitgaven staan als wekelijkse regel "Dagelijkse uitgaven (geschat)" in de tijdlijn. Bij vaste lasten met termijnen ("termijn 9 van 10") verwacht de planning alleen de resterende termijnen; na de laatste termijn verschijnt "Laatste termijn betaald". Controleer vooral zelf ingevulde datums en posten met beperkte zekerheid.

**Eenmalige grote posten**, zoals een auto die je met spaargeld betaalt, een nieuw bed of de opbrengst van een huisverkoop, worden automatisch herkend en krijgen in Transacties het label **Eenmalig**. Ze tellen niet mee in je gewone uitgaventempo en worden bij Vier antwoorden apart genoemd. Klopt het niet, gebruik dan het knopje naast het label ("eenmalig?" of "niet eenmalig"); jouw keuze wint altijd. Rapportages blijven de echte totalen tonen.

Een **scenario** vergelijkt het effect van een financiële keuze met de huidige planning. De vergelijking wijzigt geen transacties of rekeningstanden.

## Sparen, vermogen en rapportages

Sparen toont de bankstand en de bij- en afschrijvingen. Vermogen combineert betaalgeld, spaargeld, beleggingen en schulden, met peildata en kwaliteitskenmerken. Een schuld verlaagt het netto vermogen.

Rapportages vergelijken maanden, kwartalen en jaren en laten de onderliggende categorieën en transacties zien. Controlepunten kunnen een eigen status krijgen zonder de financiële bedragen te veranderen. Een maand kan na controle worden afgesloten met een notitie.

## Exporteren en bewaren

CSV is geschikt voor analyse; een JSON-back-up is bedoeld voor herstel. Een selectie-export bevat alle gevonden transacties, ook als die over meerdere schermpagina’s verdeeld zijn. Alleen de eigenaar kan na een geslaagde dry-run een back-up herstellen. Zie [back-up en herstel](back-up-en-herstel.md).
