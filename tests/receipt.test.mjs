import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./helpers.mjs";
const { extract, rowsFromBoxes } = await load("src/receipt.ts");
const TODAY = new Date("2026-12-05T12:00:00Z");
const run = (txt) => extract(txt, TODAY);

test("ticket de restaurant avec détail de TVA", () => {
  const r = run(`BRASSERIE LE COMMERCE
12 rue de la Paix
75002 PARIS
Tel 01 42 33 44 55
SIRET 123 456 789 00012
Ticket n° 4521  12/03/2026 13:05
2 Plat du jour        24,00
1 Café                 2,50
1 Eau                  4,00
Sous-total            30,50
TOTAL TTC             30,50 EUR
TVA 10,00%  27,73  2,77
CB Visa               30,50`);
  assert.deepEqual([r.merchant, r.day, r.category, r.gross, r.vat], ["BRASSERIE LE COMMERCE", "2026-03-12", "Restauration", "30,50", "2,77"]);
});

test("supermarché avec plusieurs taux de TVA", () => {
  const r = run(`CARREFOUR MARKET
Av. du Général de Gaulle
05/11/2026 18:22
Pain 1,20
Shampoing 4,90
Lait 1,10
TOTAL A PAYER 7,20
dont TVA 5,5%  0,12
TVA 20%  0,82
TOTAL TVA 0,94
Carte bancaire 7,20`);
  assert.equal(r.merchant, "CARREFOUR MARKET");
  assert.equal(r.gross, "7,20");
  assert.equal(r.vat, "0,94");
});

test("carburant : ignore le rendu et le prix au litre", () => {
  const r = run(`TOTAL ENERGIES
STATION DU PORT
Date : 02/12/26
Gazole 32,45 L x 1,789
Montant TTC 58,05
TVA 20% 9,68
Espèces 60,00
Rendu 1,95`);
  assert.deepEqual([r.gross, r.vat, r.day, r.category], ["58,05", "9,68", "2026-12-02", "Transport"]);
});

test("facture d'hôtel avec date écrite en toutes lettres", () => {
  const r = run(`Hôtel du Lac
Facture n° 2026-118
Le 14 mars 2026
Chambre 2 nuits           180,00
Taxe de séjour              4,40
Total HT                  167,45
TVA 10%                    16,75
Net à payer               184,40`);
  assert.deepEqual([r.merchant, r.day, r.category, r.gross, r.vat], ["Hôtel du Lac", "2026-03-14", "Hébergement", "184,40", "16,75"]);
});

test("reçu en anglais", () => {
  const r = run(`Blue Bottle Coffee
5 Market Street
March 3, 2026  09:14
Latte 5.50
Croissant 4.25
Subtotal 9.75
Sales Tax 0.87
Total 10.62
VISA 10.62`);
  assert.deepEqual([r.merchant, r.day, r.category, r.gross, r.vat], ["Blue Bottle Coffee", "2026-03-03", "Restauration", "10,62", "0,87"]);
});

test("billet de train : date numérique et montant sur la ligne suivante", () => {
  const r = run(`SNCF Voyageurs
TGV INOUI Paris-Lyon
Départ le 20/11/2026
Prix total
89,00 €
dont TVA 10% 8,09`);
  assert.deepEqual([r.day, r.category, r.gross, r.vat], ["2026-11-20", "Transport", "89,00", "8,09"]);
});

test("TVA estimée quand seul le taux figure", () => {
  const r = run(`LA BOULANGERIE
Total TTC 11,00
TVA 10%`);
  assert.equal(r.vat, "1,00");
  assert.equal(r.vatEstimated, true);
});

test("bruit de lecture : O pour 0, virgule espacée, séparateur de milliers", () => {
  const r = run(`ATELIER MARTIN
TOTAL TTC 1 234, 5O
TVA 20% 205,75`);
  assert.deepEqual([r.gross, r.vat], ["1234,50", "205,75"]);
});

test("dates : futur et téléphone ignorés", () => {
  const r = run(`HÔTEL RIVIERA
04.93.12.34.56
Valable jusqu'au 31/12/2030
Facturé le 01-12-2026
TOTAL 99,90`);
  assert.equal(r.day, "2026-12-01");
  assert.equal(r.gross, "99,90");
});

test("sans total explicite : prend le plus grand montant", () => {
  const r = run(`PAPETERIE DUPONT
Cahier 3,50
Stylos 12,90`);
  assert.deepEqual([r.gross, r.category], ["12,90", "Fournitures"]);
});

test("texte vide : rien d'inventé", () => {
  assert.deepEqual(run(""), { merchant: "", day: "", category: "", gross: "", vat: "", vatEstimated: false });
});

test("regroupement des morceaux de texte en lignes", () => {
  const rows = rowsFromBoxes([
    { text: "12,50", x: 0.7, y: 0.5, w: 0.1, h: 0.02 },
    { text: "TOTAL TTC", x: 0.1, y: 0.505, w: 0.3, h: 0.02 },
    { text: "BRASSERIE", x: 0.2, y: 0.1, w: 0.4, h: 0.03 },
  ]);
  assert.deepEqual(rows, ["BRASSERIE", "TOTAL TTC 12,50"]);
});
