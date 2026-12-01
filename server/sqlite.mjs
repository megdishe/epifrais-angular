import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
export function openDB(filename) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;");
  if (
    !sqlite.prepare("SELECT name FROM sqlite_master WHERE name='users'").get()
  )
    sqlite.exec(
      "BEGIN;" + readFileSync("drizzle/0000_accounts.sql", "utf8") + "COMMIT;",
    );
  const DB = {
    prepare(sql) {
      return {
        bind(...p) {
          const s = sqlite.prepare(sql);
          return {
            first: () => s.get(...p),
            all: () => ({ results: s.all(...p) }),
            run: () => ({ meta: s.run(...p) }),
          };
        },
      };
    },
    batch(stmts) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        let result = stmts.map((s) => s.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return DB;
}
