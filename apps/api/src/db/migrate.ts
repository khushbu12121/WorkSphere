import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { db, pool } from "./client";

export async function runMigrations() {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../drizzle") });
}

if (require.main === module) {
  runMigrations()
    .then(() => { console.log("✔ migrations applied"); return pool.end(); })
    .catch((e) => { console.error(e); process.exit(1); });
}
