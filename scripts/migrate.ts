import { requireEnvironment } from "./environment";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";

const databaseUrl = requireEnvironment("DATABASE_URL");
const migrationsDir = join(process.cwd(), "infra", "sql", "migrations");

async function main() {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("create table if not exists schema_migrations (filename text primary key, applied_at timestamptz not null default now())");
    const applied = await client.query<{ filename: string }>("select filename from schema_migrations");
    const appliedNames = new Set(applied.rows.map((row) => row.filename));
    const files = readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();

    for (const file of files) {
      if (appliedNames.has(file)) continue;
      const sql = readFileSync(join(migrationsDir, file), "utf8");
      await client.query(sql);
      await client.query("insert into schema_migrations (filename) values ($1) on conflict do nothing", [file]);
      console.log(`Applied ${file}`);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
  await backfillOneOffTransactions();
}

/**
 * Backfill of `transactions.one_off_auto` (migration 048, rekencontract 3.0.0).
 * Runs after every migration run, so each deploy (Dockerfile/deploy.sh run
 * `npm run db:migrate`) classifies existing data. The classifier is
 * idempotent and only writes changed rows. A failure is logged but does not
 * fail the deploy: without it the app behaves as before (nothing one-off).
 */
async function backfillOneOffTransactions() {
  const { refreshOneOffClassifications } = await import("../src/modules/finance/repository");
  const { getPool } = await import("../src/server/db/pool");
  try {
    const result = await refreshOneOffClassifications();
    console.log(`Eenmalige posten geclassificeerd: ${result.checked} transacties, ${result.changed} gewijzigd, ${result.oneOff} eenmalig.`);
  } catch (error) {
    console.error("Waarschuwing: eenmalige posten konden niet worden geclassificeerd:", error instanceof Error ? error.message : error);
  } finally {
    await getPool().end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
