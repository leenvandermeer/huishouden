import { chromium } from "playwright-core";

const baseUrl = process.env.UX_TEST_URL ?? "http://localhost:3001";
const executablePath = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const email = process.env.UX_TEST_EMAIL;
const password = process.env.UX_TEST_PASSWORD;
if (!email || !password) throw new Error("Stel UX_TEST_EMAIL en UX_TEST_PASSWORD in via de omgeving.");
const outputDir = process.env.UX_TEST_OUTPUT_DIR ?? "/tmp";
const preferredAccountId = process.env.UX_TEST_ACCOUNT_ID;
if (!preferredAccountId) throw new Error("Stel UX_TEST_ACCOUNT_ID in voor je eigen testrekening.");
const browser = await chromium.launch({ executablePath, headless: true });
const errors = [];

function relativeLuminance(rgb) {
  const channels = rgb.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
  if (channels.length !== 3) throw new Error(`Ongeldige RGB-kleur: ${rgb}`);
  const linear = channels.map((value) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const light = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const dark = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (light + 0.05) / (dark + 0.05);
}

async function assertBrandHeroContrast(page, label) {
  // The first summary section of the page (e.g. the wealth overview).
  const colors = await page.locator("main section").first().evaluate((element) => ({
    text: Array.from(element.querySelectorAll("span, p, strong")).map((item) => {
      let backgroundElement = item;
      let background = "rgb(255, 255, 255)";
      while (backgroundElement) {
        const candidate = getComputedStyle(backgroundElement).backgroundColor;
        if (candidate !== "rgba(0, 0, 0, 0)" && candidate !== "transparent") {
          background = candidate;
          break;
        }
        backgroundElement = backgroundElement.parentElement;
      }
      return { text: item.textContent?.trim().slice(0, 80), color: getComputedStyle(item).color, background };
    }),
  }));
  for (const item of colors.text.filter((item) => item.text)) {
    const ratio = contrastRatio(item.color, item.background);
    if (ratio < 4.5) throw new Error(`${label} heeft onvoldoende contrast voor "${item.text}": ${ratio.toFixed(2)}:1`);
  }
}

async function authenticatedPage(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const response = await context.request.post(`${baseUrl}/api/auth/login`, { form: { email, password } });
  if (![200, 303].includes(response.status())) throw new Error(`Login mislukt met HTTP ${response.status()}`);
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page };
}

try {
  const macbook = await authenticatedPage({ width: 1512, height: 982 });
  await macbook.page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Vandaag" }).waitFor();
  const primaryAnswer = await macbook.page.locator(".stats-strip__lead small").innerText();
  if (!/t\/m|laagste saldo/.test(primaryAnswer)) throw new Error("Vandaag noemt de horizon of het laagste saldo niet in het hoofdantwoord");
  const todaySafeValue = (await macbook.page.locator(".stats-strip__lead dd, .stats-strip__lead strong").first().innerText()).trim();
  await macbook.page.locator(".stats-strip dt").getByText("Laagste saldo", { exact: true }).waitFor();
  const calculationDetails = macbook.page.locator("details.runway-breakdown");
  await calculationDetails.locator("summary").click();
  await calculationDetails.locator(".runway-breakdown__total").waitFor();
  if (await calculationDetails.getByText("Gebruikte bronnen", { exact: true }).count()) throw new Error("Vandaag toont nog het blok Gebruikte bronnen");
  for (const label of ["Vandaag", "Planning", "Vaste lasten", "Transacties", "Rapporten"]) await macbook.page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("link", { name: label, exact: true }).waitFor();
  if ((await macbook.page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("link").count()) !== 5) throw new Error("Hoofdmenu heeft niet precies vijf items");
  await macbook.page.getByRole("link", { name: "Instellingen", exact: true }).click();
  await macbook.page.waitForURL(/\/beheer$/);
  await macbook.page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" });
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook.png`, fullPage: true, caret: "initial" });

  await macbook.page.goto(`${baseUrl}/transacties`, { waitUntil: "domcontentloaded" });
  await macbook.page.locator("ul.tx-list").waitFor();
  if (await macbook.page.getByText("Kolommen", { exact: true }).count()) throw new Error("Kolomkeuze staat nog op de transactiepagina");
  if (await macbook.page.locator("ul.tx-list > li").count() === 0) throw new Error("Transactielijst heeft geen rijen op MacBook");
  const macbookHorizontalSize = await macbook.page.locator("ul.tx-list").evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
  if (macbookHorizontalSize.scroll > macbookHorizontalSize.client + 1) throw new Error(`Transactielijst past niet op MacBook (${macbookHorizontalSize.scroll}px in ${macbookHorizontalSize.client}px)`);
  const duplicateIds = await macbook.page.evaluate(() => { const seen = new Set(); return Array.from(document.querySelectorAll("[id]")).map((element) => element.id).filter((id) => seen.has(id) || !seen.add(id)); });
  if (duplicateIds.length) throw new Error(`Transactiepagina heeft dubbele id's: ${duplicateIds.slice(0, 5).join(", ")}`);
  for (const removed of ["Patroon", "Zekerheid", "Sorteren op", "Filter opslaan"]) {
    if (await macbook.page.getByText(removed, { exact: true }).count()) throw new Error(`${removed} staat nog op de transactiepagina`);
  }
  await macbook.page.getByText("Meer filters", { exact: false }).first().waitFor();
  const filteredExport = await macbook.context.request.get(`${baseUrl}/api/export/transactions?categoryId=geen&sortBy=amount&sortDirection=asc`);
  if (filteredExport.status() !== 200 || !(await filteredExport.text()).includes('"# csv_product_version";"1.1"')) throw new Error("Gefilterde transactie-CSV voldoet niet aan productcontract 1.1");
  const todayExport = await macbook.context.request.get(`${baseUrl}/api/export/today`);
  if (todayExport.status() !== 200 || !(await todayExport.text()).includes('"# calculation_contract";"3.3.0"')) throw new Error("Vandaag-CSV ontbreekt of volgt rekencontract 3.3.0 niet");
  const forwardExport = await macbook.context.request.get(`${baseUrl}/api/export/forward`);
  if (forwardExport.status() !== 200 || !(await forwardExport.text()).includes('"frequency"')) throw new Error("Vooruit-CSV ontbreekt of mist frequentie");
  await macbook.page.goto(`${baseUrl}/vermogen`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Vermogen" }).waitFor();
  await macbook.page.getByRole("navigation", { name: "Onderdelen van rapporten" }).getByRole("link", { name: "Vermogen", exact: true }).waitFor();
  if (await macbook.page.getByText("Exporteer CSV", { exact: true }).count()) throw new Error("Vermogen toont nog een eigen CSV-knop; export staat op Back-up en herstel");
  await macbook.page.getByTestId("wealth-history-chart").waitFor();
  if (!(await macbook.page.getByTestId("wealth-history-chart").getAttribute("aria-label"))) throw new Error("Vermogensgrafiek mist een toegankelijke beschrijving");
  const wealthExport = await macbook.context.request.get(`${baseUrl}/api/export/wealth`);
  if (wealthExport.status() !== 200 || !(await wealthExport.text()).includes('"# report_type";"wealth_overview"')) throw new Error("Vermogen-CSV ontbreekt of voldoet niet aan productcontract 1.1");
  const wealthOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (wealthOverflow) throw new Error("Vermogen heeft horizontale overflow op MacBook");
  await assertBrandHeroContrast(macbook.page, "Vermogenssamenvatting in licht thema");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-vermogen.png`, fullPage: true, caret: "initial" });
  await macbook.page.waitForLoadState("networkidle");
  await macbook.page.getByRole("radio", { name: "Donker", exact: true }).click();
  await macbook.page.locator('html[data-theme="dark"]').waitFor();
  await assertBrandHeroContrast(macbook.page, "Vermogenssamenvatting in donker thema");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-vermogen-donker.png`, fullPage: true, caret: "initial" });
  await macbook.page.waitForLoadState("networkidle");
  await macbook.page.getByRole("radio", { name: "Licht", exact: true }).click();
  await macbook.page.locator('html[data-theme="light"]').waitFor();
  await macbook.page.goto(`${baseUrl}/categoriseren`, { waitUntil: "domcontentloaded" });
  await macbook.page.waitForURL("**/transacties?mode=review");
  if (!macbook.page.url().includes("/transacties?mode=review")) throw new Error("Review-inbox is niet verenigd met de transactiewerkruimte");
  await macbook.page.getByRole("heading", { level: 1, name: "Zonder categorie" }).waitFor();
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-transacties.png`, fullPage: true, caret: "initial" });

  await macbook.page.goto(`${baseUrl}/planning`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Tot je volgende inkomen" }).waitFor();
  if (await macbook.page.getByText(/Dagelijkse uitgaven zoals boodschappen zijn hier niet in meegerekend/).count()) throw new Error("Planning toont nog de oude disclaimer over dagelijkse uitgaven");
  await macbook.page.getByText("Dagelijkse uitgaven (geschat)").first().waitFor();
  const planningSafeValue = (await macbook.page.locator(".stats-strip__lead dd, .stats-strip__lead strong").first().innerText()).trim();
  if (planningSafeValue !== todaySafeValue) throw new Error(`Planning (${planningSafeValue}) en Vandaag (${todaySafeValue}) tonen een ander Veilig-bedrag`);
  await macbook.page.getByRole("link", { name: "Toon 90 dagen", exact: true }).waitFor();
  await macbook.page.locator(".stats-strip dt").getByText("Laagste saldo", { exact: true }).waitFor();
  for (const removed of ["Wat als?", "Exporteer CSV", "Nu op betaalrekeningen", "Eenmalig maken"]) {
    if (await macbook.page.getByText(removed, { exact: true }).count()) throw new Error(`${removed} staat nog op Planning`);
  }
  if (await macbook.page.locator(".planning-row").getByText(/^(Zelf ingevuld|Sterke schatting)$/).count()) throw new Error("Planningsregels tonen nog een statuslabel");
  await macbook.page.goto(`${baseUrl}/planning?days=30`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "De komende 30 dagen" }).waitFor();
  await macbook.page.getByRole("heading", { level: 2, name: "Van week tot week" }).waitFor();
  if (await macbook.page.getByText("Je planning beheren", { exact: true }).count()) throw new Error("Oud beheerblok staat nog onderaan Planning");
  const ninetyDayExport = await macbook.context.request.get(`${baseUrl}/api/export/forward?days=90`);
  if (ninetyDayExport.status() !== 200 || !(await ninetyDayExport.text()).includes('"# report_type";"forward_schedule"')) throw new Error("90-dagenplanning is niet exporteerbaar volgens het CSV-contract");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-vooruit.png`, fullPage: true, caret: "initial" });

  for (const [legacy, target] of [["/scenario", /\/planning$/], ["/sparen", /\/vermogen$/], ["/instellingen", /\/beheer#weergave$/], ["/audit", /\/exporteren#wijzigingen$/]]) {
    await macbook.page.goto(`${baseUrl}${legacy}`, { waitUntil: "domcontentloaded" });
    if (!target.test(macbook.page.url())) throw new Error(`${legacy} leidt niet door naar ${target} maar naar ${macbook.page.url()}`);
  }
  await macbook.page.getByRole("heading", { level: 2, name: "Wijzigingen" }).waitFor();
  for (const label of ["Volledige back-up", "Transacties", "Planning", "Vermogen"]) await macbook.page.locator("#downloads").getByText(label, { exact: true }).waitFor();
  const scenarioExport = await macbook.context.request.get(`${baseUrl}/api/export/scenario?type=one_off_expense&amount=250&date=2026-09-24&label=Controle`);
  if (scenarioExport.status() !== 200 || !(await scenarioExport.text()).includes('"# report_type";"scenario_comparison"')) throw new Error("Scenario-CSV ontbreekt of voldoet niet aan productcontract 1.1");

  await macbook.page.goto(`${baseUrl}/importeren`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Importeer van iedere bank" }).waitFor();
  for (const format of ["CSV", "CAMT.053", "MT940"]) await macbook.page.getByText(format, { exact: true }).waitFor();
  if (await macbook.page.getByLabel("Banknaam", { exact: true }).isVisible()) throw new Error("Optionele CSV-velden staan onnodig open op de importpagina");
  const importOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (importOverflow) throw new Error("Importeren heeft horizontale overflow op MacBook");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-importeren.png`, fullPage: true, caret: "initial" });

  await macbook.page.goto(`${baseUrl}/beheer`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Instellingen" }).waitFor();
  const managementOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (managementOverflow) throw new Error("Instellingen heeft horizontale overflow op MacBook");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-instellingen.png`, fullPage: true, caret: "initial" });

  await macbook.page.goto(`${baseUrl}/beheer/productstatus`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 1, name: "Productstatus" }).waitFor();
  const productStatusOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (productStatusOverflow) throw new Error("Productstatus heeft horizontale overflow op MacBook");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-productstatus.png`, fullPage: true, caret: "initial" });

  await macbook.page.goto(`${baseUrl}/rekeningen/${preferredAccountId}`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByTestId("account-history-chart").waitFor();
  if (!(await macbook.page.getByTestId("account-history-chart").getAttribute("aria-label"))) throw new Error("Rekeninggrafiek mist een toegankelijke beschrijving");
  const accountOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (accountOverflow) throw new Error("Rekeningdetail heeft horizontale overflow op MacBook");
  await assertBrandHeroContrast(macbook.page, "Rekeningsamenvatting in licht thema");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-rekening.png`, fullPage: true, caret: "initial" });
  await macbook.page.waitForLoadState("networkidle");
  await macbook.page.getByRole("radio", { name: "Donker", exact: true }).click();
  await macbook.page.locator('html[data-theme="dark"]').waitFor();
  await assertBrandHeroContrast(macbook.page, "Rekeningsamenvatting in donker thema");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-rekening-donker.png`, fullPage: true, caret: "initial" });
  await macbook.page.waitForLoadState("networkidle");
  await macbook.page.getByRole("radio", { name: "Licht", exact: true }).click();
  await macbook.page.locator('html[data-theme="light"]').waitFor();

  await macbook.page.setViewportSize({ width: 2048, height: 1080 });
  await macbook.page.goto(`${baseUrl}/transacties`, { waitUntil: "domcontentloaded" });
  await macbook.page.locator("ul.tx-list").waitFor();
  for (const heading of ["Datum", "Omschrijving", "Bedrag", "Categorie"]) {
    if (!(await macbook.page.getByRole("navigation", { name: "Sorteren" }).getByRole("link", { name: new RegExp(heading, "i") }).isVisible())) throw new Error(`Sorteerknop ${heading} is niet zichtbaar op groot scherm`);
  }
  const horizontalSize = await macbook.page.locator("ul.tx-list").evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
  if (horizontalSize.scroll > horizontalSize.client + 1) throw new Error(`Transactielijst past niet volledig op een groot scherm (${horizontalSize.scroll}px in ${horizontalSize.client}px)`);
  const transactionLayout = await macbook.page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    outliers: Array.from(document.querySelectorAll("body *"))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { tag: element.tagName, className: String(element.className).slice(0, 120), top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height), position: getComputedStyle(element).position };
      })
      .filter((item) => item.bottom > 1800 || item.height > 1800)
      .slice(0, 12),
  }));
  if (transactionLayout.height > 1800) throw new Error(`Transactiepagina is onnodig hoog (${transactionLayout.height}px): ${JSON.stringify(transactionLayout.outliers)}`);
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-groot-scherm-transacties.png`, fullPage: true, caret: "initial" });
  await macbook.page.goto(`${baseUrl}/vermogen`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByTestId("wealth-history-chart").waitFor();
  const wealthLargeOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (wealthLargeOverflow) throw new Error("Vermogen heeft horizontale overflow op groot scherm");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-groot-scherm-vermogen.png`, fullPage: true, caret: "initial" });

  await macbook.page.setViewportSize({ width: 1512, height: 982 });
  await macbook.page.goto(`${baseUrl}/inzicht?rapport=overzicht`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 2, name: "Vier antwoorden", exact: true }).waitFor();
  await macbook.page.goto(`${baseUrl}/inzicht?rapport=trends`, { waitUntil: "domcontentloaded" });
  const charts = macbook.page.getByTestId("financial-chart");
  await charts.first().waitFor();
  if (await macbook.page.getByRole("heading", { level: 2, name: "Vier antwoorden", exact: true }).count()) throw new Error("Vier antwoorden staat nog op Trends");
  if (await charts.count() === 0) throw new Error("Rapport bevat geen interactieve grafieken");
  if (!(await charts.first().getAttribute("aria-label"))) throw new Error("Grafieken missen een toegankelijke beschrijving");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-rapporten.png`, fullPage: true, caret: "initial" });

  // Lean report: key figures, expenses and income per category with totals; old view parameters fall back to it.
  await macbook.page.goto(`${baseUrl}/rapportages?periodType=month&view=acties&referencePeriods=6`, { waitUntil: "domcontentloaded" });
  await macbook.page.getByRole("heading", { level: 2, name: "Uitgaven per categorie" }).waitFor();
  await macbook.page.getByRole("heading", { level: 2, name: "Inkomsten per categorie" }).waitFor();
  await macbook.page.getByText("Totaal uitgaven", { exact: true }).waitFor();
  await macbook.page.getByText("Totaal inkomsten", { exact: true }).waitFor();
  if (await macbook.page.getByText("Wat valt op?", { exact: true }).count()) throw new Error("Rapportage toont nog analyseblokken");
  if (await macbook.page.locator('[data-testid="financial-chart"]').count()) throw new Error("Rapportage toont nog grafieken");
  const reportExport = await macbook.context.request.get(`${baseUrl}/api/export/report?periodType=month`);
  if (reportExport.status() !== 200 || !(await reportExport.text()).includes('"Huishouden maandrapport"')) throw new Error("Maandrapport is niet exporteerbaar");
  const reportOverflow = await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (reportOverflow) throw new Error("Rapportages heeft horizontale overflow op MacBook");
  await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-rapportages.png`, fullPage: true, caret: "initial" });

  for (const [periodType, label, heading, exportName] of [["quarter", "quarter", "Kwartaalrapport 20", "kwartaalrapport"], ["year", "year", "Jaarrapport 20", "jaarrapport"]]) {
    await macbook.page.goto(`${baseUrl}/rapportages?periodType=${periodType}&view=maanden&referencePeriods=3`, { waitUntil: "domcontentloaded" });
    if (await macbook.page.getByLabel("Periode", { exact: true }).inputValue() !== label) throw new Error(`${heading}: periodetype niet bewaard`);
    const pageHeading = (await macbook.page.locator("h1").textContent())?.trim() ?? "";
    if (!pageHeading.startsWith(heading)) throw new Error(`Rapport heeft een onjuiste kop: ${pageHeading}`);
    const periodExport = await macbook.context.request.get(`${baseUrl}/api/export/report?periodType=${periodType}`);
    if (periodExport.status() !== 200 || !(await periodExport.text()).includes(`"Huishouden ${exportName}"`)) throw new Error(`${heading} is niet exporteerbaar`);
    if (await macbook.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) throw new Error(`${heading} heeft horizontale overflow op MacBook`);
    await macbook.page.screenshot({ path: `${outputDir}/huishouden-ux-macbook-rapportages-${periodType}.png`, fullPage: true, caret: "initial" });
  }
  await macbook.context.close();

  const mobile = await authenticatedPage({ width: 390, height: 844 });
  await mobile.page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "Vandaag" }).waitFor();
  const overflows = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (overflows) throw new Error("Dashboard heeft horizontale overflow op mobiel");
  const mobileCalculation = mobile.page.locator("details.runway-breakdown");
  await mobileCalculation.locator("summary").click();
  if ((await mobileCalculation.evaluate((element) => getComputedStyle(element).position)) !== "fixed") throw new Error("Uitleg over veilig te besteden opent niet als mobiele sheet");
  await mobileCalculation.locator(".runway-breakdown__total").waitFor();
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile.png`, fullPage: true, caret: "initial" });
  await mobile.page.keyboard.press("Escape");
  await mobile.page.goto(`${baseUrl}/vaste-lasten`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 2, name: "Inkomsten" }).waitFor();
  await mobile.page.getByRole("heading", { level: 2, name: "Vaste lasten" }).waitFor();
  for (const removed of ["Betaalcyclus", "Exporteer CSV", "Kandidaten", "Signalen"]) {
    if (await mobile.page.getByText(removed, { exact: true }).count()) throw new Error(`${removed} staat nog op Vaste lasten`);
  }
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-vooruit.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/planning?days=30`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "De komende 30 dagen" }).waitFor();
  if (await mobile.page.getByText("Je planning beheren", { exact: true }).count()) throw new Error("Oud beheerblok staat mobiel nog onderaan Planning");
  const planningOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (planningOverflow) throw new Error("Vooruit heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-planning.png`, fullPage: true, caret: "initial" });
  if ((await mobile.page.getByRole("navigation", { name: "Mobiele hoofdnavigatie" }).getByRole("link").count()) !== 5) throw new Error("Mobiele onderbalk heeft niet precies vijf items");
  if (!(await mobile.page.getByRole("link", { name: "Instellingen", exact: true }).isVisible())) throw new Error("Tandwiel voor Instellingen staat niet in de mobiele header");
  if (!(await mobile.page.getByRole("button", { name: "Uitloggen", exact: true }).isVisible())) throw new Error("Uitloggen staat niet in de mobiele header");
  await mobile.page.goto(`${baseUrl}/importeren`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "Importeer van iedere bank" }).waitFor();
  await mobile.page.getByText("CAMT.053", { exact: true }).first().waitFor();
  const importMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (importMobileOverflow) throw new Error("Importeren heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-importeren.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/beheer`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "Instellingen" }).waitFor();
  const settingsMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (settingsMobileOverflow) throw new Error("Instellingen heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-instellingen.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/beheer/productstatus`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "Productstatus" }).waitFor();
  const productStatusMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (productStatusMobileOverflow) throw new Error("Productstatus heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-productstatus.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/vermogen`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByRole("heading", { level: 1, name: "Vermogen" }).waitFor();
  const wealthMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (wealthMobileOverflow) throw new Error("Vermogen heeft horizontale overflow op mobiel");
  await assertBrandHeroContrast(mobile.page, "Mobiele vermogenssamenvatting in licht thema");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-vermogen.png`, fullPage: true, caret: "initial" });
  await mobile.page.evaluate(() => {
    localStorage.setItem("huishouden-theme", "dark");
    document.documentElement.dataset.theme = "dark";
    document.documentElement.dataset.themePreference = "dark";
    document.documentElement.style.colorScheme = "dark";
  });
  await mobile.page.locator('html[data-theme="dark"]').waitFor();
  await assertBrandHeroContrast(mobile.page, "Mobiele vermogenssamenvatting in donker thema");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-vermogen-donker.png`, fullPage: true, caret: "initial" });
  await mobile.page.evaluate(() => {
    localStorage.setItem("huishouden-theme", "light");
    document.documentElement.dataset.theme = "light";
    document.documentElement.dataset.themePreference = "light";
    document.documentElement.style.colorScheme = "light";
  });
  await mobile.page.locator('html[data-theme="light"]').waitFor();
  await mobile.page.goto(`${baseUrl}/rapportages?periodType=month`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByText("Totaal uitgaven", { exact: true }).waitFor();
  const reportMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (reportMobileOverflow) throw new Error("Rapportages heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-rapportages.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/rapportages?periodType=quarter&view=maanden&referencePeriods=3`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByText("Totaal inkomsten", { exact: true }).waitFor();
  const quarterMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (quarterMobileOverflow) throw new Error("Kwartaalrapport heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-rapportages-kwartaal.png`, fullPage: true, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/transacties`, { waitUntil: "domcontentloaded" });
  await mobile.page.locator("ul.tx-list > li").first().waitFor();
  if (await mobile.page.locator("table").count()) throw new Error("Transacties rendert nog een tabel naast de lijst");
  if (!(await mobile.page.getByLabel("Categorie", { exact: true }).isVisible())) throw new Error("Categoriefilter is niet zichtbaar op mobiel");
  await mobile.page.getByText("Meer filters", { exact: false }).first().click();
  if (!(await mobile.page.getByLabel("Rekening", { exact: true }).isVisible())) throw new Error("Rekeningfilter is niet bereikbaar onder Meer filters");
  const transactionOverflows = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (transactionOverflows) throw new Error("Transactiepagina heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-transacties.png`, fullPage: false, caret: "initial" });
  await mobile.page.goto(`${baseUrl}/rekeningen/${preferredAccountId}`, { waitUntil: "domcontentloaded" });
  await mobile.page.getByTestId("account-history-chart").waitFor();
  const accountMobileOverflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (accountMobileOverflow) throw new Error("Rekeningdetail heeft horizontale overflow op mobiel");
  await mobile.page.screenshot({ path: `${outputDir}/huishouden-ux-mobile-rekening.png`, fullPage: true, caret: "initial" });
  await mobile.context.close();

  if (errors.length) throw new Error(`Browserconsole bevat fouten:\n${errors.join("\n")}`);
  console.log(`UX-smoketest geslaagd. Screenshots staan in ${outputDir}/huishouden-ux-*.png`);
} finally {
  await browser.close();
}
