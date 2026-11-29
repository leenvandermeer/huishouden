import assert from "node:assert/strict";
import test from "node:test";
import { defaultCategories, defaultCategoryGroups, INSERT_MISSING_CATEGORY_SQL, withMissingDefaultCategories } from "../src/modules/finance/default-categories";
import { marketCategories } from "../src/modules/finance/market-mapping";

const EXPECTED_GROUPS = ["Inkomen", "Wonen", "Energie & water", "Verzekeringen", "Telefoon & abonnementen", "Vervoer", "Boodschappen & huishouden", "Kleding & verzorging", "Kinderen", "Vrije tijd", "Zorg", "Giften & overig", "Financiën"];

test("de standaardstructuur heeft precies 13 hoofdgroepen", () => {
  const all = [...defaultCategories, ...marketCategories];
  const roots = all.filter((category) => !category.parent).map((category) => category.name);
  assert.deepEqual([...roots].sort(), [...EXPECTED_GROUPS].sort());
  assert.deepEqual(defaultCategoryGroups.map((category) => category.name), EXPECTED_GROUPS);
});

test("elke standaardsubcategorie hangt onder een bestaande hoofdgroep en ids zijn uniek", () => {
  const all = [...defaultCategories, ...marketCategories];
  assert.equal(new Set(all.map((category) => category.id)).size, all.length);
  const groups = new Set(all.filter((category) => !category.parent).map((category) => category.name));
  for (const category of all.filter((item) => item.parent)) assert.ok(groups.has(category.parent!), `${category.id} -> ${category.parent}`);
  assert.ok(!all.some((category) => category.id === "gezin" || category.id === "ontsparen"), "gearchiveerde categorieën horen niet in de standaard");
});

test("ensureDefaultCategories overschrijft geen bestaande naam, parent of type", () => {
  const existing = [
    { id: "financien", name: "Mijn geld", kind: "reservering" as const },
    { id: "bankkosten", name: "Bank", parent: "Mijn geld", kind: "variabele_uitgave" as const },
  ];
  const result = withMissingDefaultCategories(existing);
  assert.deepEqual(result.find((category) => category.id === "financien"), existing[0]);
  assert.deepEqual(result.find((category) => category.id === "bankkosten"), existing[1]);
  assert.ok(result.some((category) => category.id === "groep-zorg"), "ontbrekende standaardcategorie wordt aangemaakt");
  assert.equal(result.length, existing.length + defaultCategories.length - 2);
});

test("ensureDefaultCategories heractiveert geen gearchiveerde categorie", () => {
  const archived = { id: "vervoer", name: "Vervoer", kind: "variabele_uitgave" as const, validTo: "2026-11-01" };
  const result = withMissingDefaultCategories([archived]);
  assert.equal(result.find((category) => category.id === "vervoer")?.validTo, "2026-11-01");
});

test("de SQL voegt alleen ontbrekende categorieën toe", () => {
  assert.match(INSERT_MISSING_CATEGORY_SQL, /on conflict \(id\) do nothing/);
  assert.doesNotMatch(INSERT_MISSING_CATEGORY_SQL, /do update|valid_to/);
});
