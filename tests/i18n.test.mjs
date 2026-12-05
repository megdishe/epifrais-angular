import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { load } from "./helpers.mjs";
const { EN } = await load("src/i18n-en.ts");
const { t } = await load("src/i18n.ts");

test("toutes les clés t() du code ont une traduction anglaise", () => {
  const files = readdirSync("src").filter((f) => /\.(ts|html)$/.test(f) && f !== "i18n-en.ts").map((f) => readFileSync("src/" + f, "utf8"));
  const missing = new Set();
  for (const s of files)
    for (const m of s.matchAll(/\bt\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g)) {
      const k = (m[1] ?? m[2]).replace(/\\'/g, "'");
      if (!(k in EN)) missing.add(k);
    }
  assert.deepEqual([...missing], []);
});

test("les paramètres {x} sont identiques dans les deux langues", () => {
  const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(EN)) assert.equal(ph(v), ph(k), k);
});

test("t() remplace les paramètres (français par défaut hors navigateur)", () => {
  assert.equal(t("Année {y}", { y: 2026 }), "Année 2026");
});
