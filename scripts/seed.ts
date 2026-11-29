import { requireEnvironment } from "./environment";
import { hash } from "@node-rs/argon2";
import { Pool } from "pg";
import { defaultCategories, INSERT_MISSING_CATEGORY_SQL } from "../src/modules/finance/default-categories";
import { marketCategories, marketMappingRules } from "../src/modules/finance/market-mapping";

const databaseUrl = requireEnvironment("DATABASE_URL");
const adminEmail = requireEnvironment("SEED_ADMIN_EMAIL");
const adminPassword = requireEnvironment("SEED_ADMIN_PASSWORD");
const adminName = process.env.SEED_ADMIN_NAME?.trim() || "Beheerder";
const forceAdminPassword = process.env.SEED_ADMIN_PASSWORD_FORCE === "true";
const seedCategories = [...defaultCategories, ...marketCategories];
const seedRules = marketMappingRules;

async function main() {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query("begin");

    for (const category of seedCategories) {
      // Only missing categories: a deploy never renames, moves or re-activates the household's own structure.
      await client.query(INSERT_MISSING_CATEGORY_SQL, [category.id, category.name, category.parent ?? null, category.kind]);
    }

    for (const rule of seedRules) {
      // Only missing rules, and never for an archived category: a deploy does not re-activate rules the household switched off.
      await client.query(
        `insert into categorization_rules (id, pattern, category_id, kind, active)
         select $1, $2, $3, $4, true
         where exists (select 1 from categories where id = $3 and valid_to is null)
         on conflict (id) do nothing`,
        [rule.id, rule.pattern, rule.categoryId, rule.kind],
      );
    }

    const existingUser = await client.query<{ id: string }>("select id from users where lower(email) = lower($1)", [adminEmail]);
    if (existingUser.rows.length === 0 || forceAdminPassword) {
      if (adminPassword.length < 12) throw new Error("Wachtwoord moet minimaal 12 tekens hebben.");
      const passwordHash = await hash(adminPassword);
      await client.query(
        `insert into users (id, name, email, password_hash, role)
         values ('usr_owner', $3, $1, $2, 'owner')
         on conflict (email) do update set name = excluded.name, password_hash = excluded.password_hash, role = excluded.role, disabled_at = null`,
        [adminEmail, passwordHash, adminName],
      );
    } else {
      await client.query(
        `update users
         set role = 'owner',
             disabled_at = null
         where lower(email) = lower($1)`,
        [adminEmail],
      );
    }

    await client.query("commit");
    console.log(`Seeded owner user: ${adminEmail}`);
    console.log(existingUser.rows.length === 0 ? "Seeded owner password for new user." : forceAdminPassword ? "Forced owner password reset from SEED_ADMIN_PASSWORD." : "Kept existing owner password.");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
