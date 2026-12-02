import { runMigrations } from "./migrate";
import { closeDb } from "./index";

async function main() {
  const res = await runMigrations();
  console.log(
    `Migrations complete. Applied: ${res.applied.length ? res.applied.join(", ") : "none"}${
      res.backupPath ? ` (backup: ${res.backupPath})` : ""
    }`,
  );
  closeDb();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
