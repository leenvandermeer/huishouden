/**
 * Historische match en eigen rekeningen.
 *
 * Een historische match (zelfde tegenrekening of tegenpartij als eerder
 * gecategoriseerde transacties) slaat een transactie over waarvan de
 * tegenrekening een eigen rekening is: een IBAN van een rekening met
 * own_account = true of een alias daarvan. Zo'n boeking is een overboeking
 * tussen eigen rekeningen; die blijft open voor de interne-overboekingenlogica
 * in plaats van de categorie van eerdere, toevallig gelijke tegenrekeningen te
 * erven (bijvoorbeeld "bankkosten" op een uitboeking van spaar naar betaal).
 */

/** Same normalisation as account aliases: no whitespace, upper case. */
export function normalizeAccountKey(value?: string | null) {
  return (value ?? "").replace(/\s/g, "").toUpperCase();
}

/** True when the counter account is the IBAN or an alias of one of the household's own accounts. */
export function isOwnCounterAccount(counterAccount: string | null | undefined, ownAccountKeys: Iterable<string>) {
  const key = normalizeAccountKey(counterAccount);
  if (!key) return false;
  for (const own of ownAccountKeys) {
    if (normalizeAccountKey(own) === key) return true;
  }
  return false;
}

/** Mirrors the SQL in applyHistoricalCategoryMatches: no historical match for transfers to or from an own account. */
export function historicalMatchAllowed(transaction: { counterAccount?: string | null }, ownAccountKeys: Iterable<string>) {
  return !isOwnCounterAccount(transaction.counterAccount, ownAccountKeys);
}

/**
 * SQL predicate: `column` (a counter account) is the IBAN or an alias of an own
 * account. Archived own accounts count too: they are still the household's money.
 */
export function ownCounterAccountSql(column: string) {
  const key = `upper(regexp_replace(coalesce(${column}, ''), '[[:space:]]', '', 'g'))`;
  return `(${key} <> '' and (
    exists (
      select 1 from accounts own_account
      where own_account.own_account = true
        and upper(regexp_replace(coalesce(own_account.iban, ''), '[[:space:]]', '', 'g')) = ${key}
    )
    or exists (
      select 1 from account_aliases own_alias
      join accounts alias_account on alias_account.id = own_alias.account_id and alias_account.own_account = true
      where upper(regexp_replace(own_alias.alias, '[[:space:]]', '', 'g')) = ${key}
    )
  ))`;
}
