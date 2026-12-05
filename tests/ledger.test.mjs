import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/ledger.ts"], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const mod = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("euros formate en français", () => {
  assert.match(mod.euros(1234), /12,34/);
});
test("cents convertit un montant saisi", () => {
  assert.equal(mod.cents("12,34"), 1234);
});
test("categories non vides", () => {
  assert.ok(Object.keys(mod.cats).length > 0 || mod.cats.length > 0);
});

test("csv : format tableur français et neutralisation des formules", () => {
  const out = mod.csv([{ id: "x", day: "2026-03-05", merchant: "=cmd|' /C calc'!A0", category: "Transport", gross: 1250, vat: 208, memo: 'dit "bonjour"; ok' }]);
  assert.ok(out.startsWith("﻿Date;Fournisseur;Catégorie;HT;TVA;TTC;Objet\r\n"));
  assert.match(out, /05\/03\/2026;'=cmd/);
  assert.match(out, /;10,42;2,08;12,50;"dit ""bonjour""; ok"/);
});
