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

De kolom Categorie is zelf het keuzeveld: een nieuwe keuze wordt direct opgeslagen. Vink eerst **Voor alle betalingen van …** aan en kies dan de categorie om er een regel van te maken (die deelt ook eerdere betalingen van die tegenpartij opnieuw in; bij een transactie die al een categorie heeft gebruik je **Regel opslaan**); de herkenningstekst en het zoekbereik worden automatisch gekozen. Regels stel je fijner af onder **Mappingregels**. Onder **Bedraggrens (optioneel)** geef je een regel een bedrag van en tot: de regel geldt dan alleen voor bedragen daartussen, inclusief de grenzen en ongeacht plus of min. Een regel met bedraggrens gaat voor een regel zonder grens op dezelfde tegenpartij. Voor je eigen onderneming is dat niet nodig: zet alle uitkeringen in **Onderneming**; Huishouden verdeelt ze zelf per maand (zie Instellingen). Bij een transactie zonder categorie kan een voorstel staan; met **Gebruiken** neem je het over. Selecteer meerdere transacties om ze in één keer een categorie te geven. Inkomsten- en uitgavenregels houden rekening met het bedragteken. Een categorie die je zelf kiest, enkel of in bulk, wordt nooit meer door een regel overschreven, ook niet bij een volgende import. Onbekende transacties worden niet automatisch als Overig weggeschreven.

Categorieën staan onder **Categorieën** in 13 hoofdgroepen, zoals Wonen, Boodschappen & huishouden, Vrije tijd en Financiën. Een nieuwe categorie zet je onder een van die hoofdgroepen. Wat je daar hernoemt, verplaatst of archiveert blijft zo: een import of het opnieuw toepassen van regels zet de standaardindeling niet terug.

Een betaling die automatisch dezelfde categorie krijgt als eerdere betalingen aan dezelfde tegenrekening ("Historische match") gebeurt nooit bij een overboeking tussen je eigen rekeningen. Die blijft open zodat de app hem als interne overboeking kan herkennen, of zodat je hem zelf indeelt.

Interne overboekingen worden apart herkend. Overboeken naar sparen is geen consumptieve uitgave en verandert het totale vermogen niet. Bankkosten zijn wel echte kosten.

## Vaste lasten

Controleer voorgestelde vaste lasten voordat je ze accepteert. Beheer bedrag, frequentie en categorie. Een betaling per vier weken kent dertien termijnen per jaar en is niet hetzelfde als een maandbetaling.

## Vandaag, Vooruit en scenario’s

**Vandaag** toont **Veilig te besteden**: wat er deze cyclus **over is van je inkomen** na vaste lasten, reserveringen voor potjes, geplande posten en je gewone uitgaventempo, nooit meer dan je laagste verwachte saldo, min een kleine onzekerheidsbuffer. Het geld dat nu op je betaalrekeningen staat is je **buffer** en telt niet mee als bestedingsruimte. De berekening kijkt vooruit tot je *tweede* volgende inkomen (minimaal 31, maximaal 62 dagen), want het eerstvolgende inkomen is al nodig voor de lasten van de maand daarna; wat op de dag van dat tweede inkomen gebeurt, hoort al bij de volgende cyclus. Onder het hoofdgetal staat "over van je inkomen t/m [datum]", of "beperkt door laagste saldo op [datum]" als je saldo onderweg te laag wordt. **Per dag** is wat je daarbovenop per dag extra kunt uitgeven, naast je gewone tempo. Is het bedrag negatief, dan staat er **Tekort € X t/m [datum]**: je inkomen dekt deze maand je uitgaven niet en het verschil komt uit je buffer of spaargeld. Je gewone tempo is het middelste maandtotaal (mediaan) van je variabele uitgaven over de laatste zes volledige maanden, zonder sparen, banksparen, beleggen, interne overboekingen en eenmalige posten. Onder **Waarom dit bedrag?** staat de optelsom: inkomsten deze cyclus − vaste lasten − reserveringen − dagelijkse uitgaven = over van je inkomen, eventueel − beperking door het laagste saldo, − buffer = veilig; het saldo op je betaalrekeningen staat eronder als informatie. Onzeker inkomen telt voorzichtig mee (het laagste bedrag, en bij lage zekerheid twee dagen later).

**Planning** gebruikt precies dezelfde berekening en toont hetzelfde Veilig te besteden als Vandaag, met daarnaast het **laagste saldo binnen 30, 60 of 90 dagen**. Je gewone uitgaven staan als wekelijkse regel "Dagelijkse uitgaven (geschat)" in de tijdlijn. Bij vaste lasten met termijnen ("termijn 9 van 10") verwacht de planning alleen de resterende termijnen; na de laatste termijn verschijnt "Laatste termijn betaald". Controleer vooral zelf ingevulde datums en posten met beperkte zekerheid.

**Eenmalige grote posten**, zoals een auto die je met spaargeld betaalt, een nieuw bed of de opbrengst van een huisverkoop, worden automatisch herkend en krijgen in Transacties het label **Eenmalig**. Ze tellen niet mee in je gewone uitgaventempo en worden bij Vier antwoorden apart genoemd. Klopt het niet, gebruik dan het knopje naast het label ("eenmalig?" of "niet eenmalig"); jouw keuze wint altijd. Rapportages blijven de echte totalen tonen.

Een **scenario** vergelijkt het effect van een financiële keuze met de huidige planning. De vergelijking wijzigt geen transacties of rekeningstanden.

## Sparen, vermogen en rapportages

Sparen toont de bankstand en de bij- en afschrijvingen. Vermogen combineert betaalgeld, spaargeld, beleggingen en schulden, met peildata en kwaliteitskenmerken. Een schuld verlaagt het netto vermogen.

Het **Maandrapport** (Rapporten › Maandrapport) laat zien waar het geld in een periode heen ging. Kies maand, kwartaal of jaar en de periode. Bovenaan staan vier kerncijfers: Inkomsten, Uitgaven, Onder aan de streep en Gespaard (netto naar sparen). Daaronder staan de uitgaven per categorie, gegroepeerd per hoofdgroep met het bedrag en het aandeel in het totaal, en de inkomsten per categorie, elk met een totaalregel. Klik op een categorie voor de transacties. Met **Download CSV** exporteer je het rapport. Grafieken, vergelijkingen met eerdere periodes en trends vind je onder **Overzicht** en **Trends**.

De jaartabel (Rapporten › Jaar) is ingedeeld in blokken: Inkomsten, Uitgaven (met **Totaal uitgaven**), Resultaat (**Onder aan de streep**, groen bij een overschot, oranje bij een tekort), Sparen & beleggen en de standen aan het eind van elke maand. De kolom **Jaar** is het jaartotaal; bij de standen staat daar de eindstand ("eind"). **Gem.** is het gemiddelde over de maanden met gegevens. Maanden zonder gegevens tonen "—". Onder Inkomsten en Variabele uitgaven staat een kleine regel **waarvan eenmalig** als er dat jaar eenmalige posten waren. De CSV-export volgt dezelfde blokken en regels.

### Inkomen uit je onderneming

Keer je jezelf uit vanuit je eigen onderneming, zet die bijschrijvingen dan in de categorie **Onderneming**. Per kalendermaand telt de eerste € 5.500 netto als salaris (regel **Onderneming**); alles daarboven is extra onttrekking (regel **Onderneming extra**). Eén overboeking van € 7.000 wordt dus € 5.500 salaris en € 1.500 extra; € 4.000 en € 1.000 in dezelfde maand samen € 5.000 salaris. Een terugstorting naar de onderneming wordt met die maand verrekend. Wat je zelf in **Onderneming extra** zet, telt altijd als extra. Het bedrag van € 5.500 wijzig je op **Instellingen** bij **Salaris uit onderneming per maand (max.)**. Rapportages, de rapport-CSV en Inzicht tonen deze verdeling; kwartaal en jaar zijn de som van de maanden en de totalen veranderen niet. In de prognose telt alleen het salarisdeel als vast inkomen (een handmatig gepland inkomen blijft zoals jij het invoerde).

## Exporteren en bewaren

CSV is geschikt voor analyse; een JSON-back-up is bedoeld voor herstel. Een selectie-export bevat alle gevonden transacties, ook als die over meerdere schermpagina’s verdeeld zijn. Alleen de eigenaar kan na een geslaagde dry-run een back-up herstellen. Zie [back-up en herstel](back-up-en-herstel.md).
