import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./helpers.mjs";
const { words, euroWords, pdfName, uniqueNames, periodSlug } = await load("src/naming.ts");

test("nombres en lettres : cas délicats du français", () => {
  const cases = {
    0: "zéro", 1: "un", 16: "seize", 17: "dix-sept", 21: "vingt et un", 22: "vingt-deux", 31: "trente et un",
    60: "soixante", 70: "soixante-dix", 71: "soixante et onze", 72: "soixante-douze", 77: "soixante-dix-sept",
    80: "quatre-vingts", 81: "quatre-vingt-un", 90: "quatre-vingt-dix", 91: "quatre-vingt-onze", 99: "quatre-vingt-dix-neuf",
    100: "cent", 101: "cent un", 180: "cent quatre-vingts", 200: "deux cents", 201: "deux cent un", 280: "deux cent quatre-vingts",
    999: "neuf cent quatre-vingt-dix-neuf", 1000: "mille", 1001: "mille un", 1080: "mille quatre-vingts", 2000: "deux mille",
    21000: "vingt et un mille", 80000: "quatre-vingt mille", 80001: "quatre-vingt mille un", 200000: "deux cent mille",
    1000000: "un million", 2000000: "deux millions", 2000080: "deux millions quatre-vingts", 999999999:
      "neuf cent quatre-vingt-dix-neuf millions neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf",
  };
  for (const [n, w] of Object.entries(cases)) assert.equal(words(Number(n)), w, n);
});

test("montant arrondi à l'euro, singulier et pluriel", () => {
  assert.equal(euroWords(1249), "douze euros");
  assert.equal(euroWords(1250), "treize euros");
  assert.equal(euroWords(100), "un euro");
  assert.equal(euroWords(49), "zéro euro");
  assert.equal(euroWords(8000), "quatre-vingts euros");
  assert.equal(euroWords(100000000), "un million d'euros");
});

test("nom de PDF : date, catégorie, montant en lettres, caractères sûrs", () => {
  assert.equal(pdfName({ day: "2026-03-12", category: "Restauration", gross: 1250 }), "2026-03-12_Restauration_treize-euros.pdf");
  assert.equal(pdfName({ day: "2026-03-12", category: "Hébergement", gross: 8000 }), "2026-03-12_Hebergement_quatre-vingts-euros.pdf");
  assert.equal(pdfName({ day: "2026-03-12", category: "Télécommunications", gross: 21100 }), "2026-03-12_Telecommunications_deux-cent-onze-euros.pdf");
  assert.match(pdfName({ day: "2026-01-02", category: "../x/é", gross: 5 }), /^[A-Za-z0-9._-]+$/);
});

test("doublons : suffixes -1, -2, -3 pour tout le groupe", () => {
  const n = { day: "2026-03-12", category: "Transport", gross: 500 };
  assert.deepEqual(uniqueNames([n, n, { ...n, gross: 600 }, n]), [
    "2026-03-12_Transport_cinq-euros-1.pdf", "2026-03-12_Transport_cinq-euros-2.pdf", "2026-03-12_Transport_six-euros.pdf", "2026-03-12_Transport_cinq-euros-3.pdf",
  ]);
});

test("période", () => {
  assert.equal(periodSlug("2026"), "2026");
  assert.equal(periodSlug("2026-03"), "2026-03");
  assert.equal(periodSlug(""), "Tout");
});

test("style chiffres et arrondi à l'euro", () => {
  assert.equal(pdfName({ day: "2026-03-12", category: "Restauration", gross: 11315 }, "digits"), "2026-03-12_Restauration_113EUR.pdf");
  assert.equal(pdfName({ day: "2026-03-12", category: "Restauration", gross: 50 }, "digits"), "2026-03-12_Restauration_1EUR.pdf");
  assert.equal(pdfName({ day: "2026-03-12", category: "Restauration", gross: 11315 }), "2026-03-12_Restauration_cent-treize-euros.pdf");
  const n = { day: "2026-03-12", category: "Transport", gross: 11315 };
  assert.deepEqual(uniqueNames([n, { ...n, gross: 11340 }], "digits"), ["2026-03-12_Transport_113EUR-1.pdf", "2026-03-12_Transport_113EUR-2.pdf"]);
});
