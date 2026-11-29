import type { Category } from "./types";

/**
 * De 13 hoofdgroepen. Een subcategorie verwijst via `parent` naar de NAAM van
 * zo'n groep; de groepsrij zelf moet bestaan (actief, zonder parent), anders
 * toont de categoriepagina de groep niet als kiesbare hoofdgroep.
 */
export const defaultCategoryGroups: Category[] = [
  { id: "inkomen", name: "Inkomen", kind: "inkomen" },
  { id: "wonen", name: "Wonen", kind: "vaste_last" },
  { id: "groep-energie-water", name: "Energie & water", kind: "vaste_last" },
  { id: "verzekeringen", name: "Verzekeringen", kind: "vaste_last" },
  { id: "groep-telefoon-abonnementen", name: "Telefoon & abonnementen", kind: "vaste_last" },
  { id: "vervoer", name: "Vervoer", kind: "variabele_uitgave" },
  { id: "groep-boodschappen-huishouden", name: "Boodschappen & huishouden", kind: "variabele_uitgave" },
  { id: "groep-kleding-verzorging", name: "Kleding & verzorging", kind: "variabele_uitgave" },
  { id: "groep-kinderen", name: "Kinderen", kind: "variabele_uitgave" },
  { id: "groep-vrije-tijd", name: "Vrije tijd", kind: "variabele_uitgave" },
  { id: "groep-zorg", name: "Zorg", kind: "variabele_uitgave" },
  { id: "groep-giften-overig", name: "Giften & overig", kind: "variabele_uitgave" },
  { id: "financien", name: "Financiën", kind: "reservering" },
];

/**
 * Standaardcategorieën die de code zelf nodig heeft (systeemcategorieën en
 * categorieën waar import en interne-overboekingenlogica naar schrijven).
 * Ze worden alleen aangemaakt als ze ontbreken; bestaande rijen (naam, parent,
 * type, archivering) blijven zoals de gebruiker ze heeft ingesteld.
 */
export const defaultCategories: Category[] = [
  ...defaultCategoryGroups,
  { id: "salaris", name: "Salaris", parent: "Inkomen", kind: "inkomen" },
  { id: "overig-inkomen", name: "Overig inkomen", parent: "Inkomen", kind: "inkomen" },
  { id: "onderneming-extra", name: "Onderneming extra", parent: "Inkomen", kind: "inkomen" },
  { id: "energie", name: "Energie", parent: "Energie & water", kind: "vaste_last" },
  { id: "boodschappen", name: "Boodschappen", parent: "Boodschappen & huishouden", kind: "variabele_uitgave" },
  { id: "zakgeld", name: "Zakgeld", parent: "Kinderen", kind: "variabele_uitgave" },
  { id: "vakantie", name: "Vakantie", parent: "Vrije tijd", kind: "reservering" },
  { id: "overig", name: "Overig", parent: "Giften & overig", kind: "variabele_uitgave" },
  { id: "bankkosten", name: "Bankkosten", parent: "Financiën", kind: "vaste_last" },
  { id: "sparen", name: "Naar spaarrekening", parent: "Financiën", kind: "reservering" },
  { id: "potje-opname", name: "Uit spaarrekening", parent: "Financiën", kind: "interne_overboeking" },
  { id: "banksparen", name: "Banksparen", parent: "Financiën", kind: "reservering" },
  { id: "intern", name: "Interne overboeking", parent: "Financiën", kind: "interne_overboeking" },
];

/**
 * Maakt een ontbrekende standaardcategorie aan en laat een bestaande rij met
 * rust: geen overschrijven van name/parent/kind en geen heractivering
 * (valid_to blijft staan). Parameters: id, name, parent, kind.
 */
export const INSERT_MISSING_CATEGORY_SQL = `insert into categories (id, name, parent, kind)
values ($1, $2, $3, $4)
on conflict (id) do nothing`;

/** Pure tegenhanger van INSERT_MISSING_CATEGORY_SQL: het resultaat na het aanvullen van standaardcategorieën. */
export function withMissingDefaultCategories(existing: Category[], defaults: Category[] = defaultCategories): Category[] {
  const known = new Set(existing.map((category) => category.id));
  return [...existing, ...defaults.filter((category) => !known.has(category.id))];
}

/**
 * Categorieën die niet verwijderd of gearchiveerd kunnen worden: de code schrijft
 * er zelf naartoe (interne overboekingen, sparen, bankkosten) of gebruikt ze als vangnet.
 * Omdat standaardcategorieën niet meer automatisch worden heractiveerd, moeten deze actief blijven.
 */
export const PROTECTED_CATEGORY_IDS = ["intern", "sparen", "potje-opname", "ontsparen", "bankkosten", "overig", "overig-inkomen"] as const;

/**
 * Inkomen dat nooit als structureel (terugkerend) inkomen geldt, ook niet als het
 * regelmatig binnenkomt: extra onttrekkingen uit de eigen onderneming boven het vaste salaris.
 */
export const NON_STRUCTURAL_INCOME_CATEGORY_IDS = ["onderneming-extra"] as const;

export function isNonStructuralIncomeCategory(categoryId?: string | null) {
  return Boolean(categoryId && (NON_STRUCTURAL_INCOME_CATEGORY_IDS as readonly string[]).includes(categoryId));
}
