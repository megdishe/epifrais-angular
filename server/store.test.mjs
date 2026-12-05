// Teste src/store.ts (stockage sur l'appareil) dans Node avec une IndexedDB simulée.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { indexedDB, IDBKeyRange } from "fake-indexeddb";

const out = await build({ entryPoints: ["src/store.ts"], bundle: true, format: "esm", platform: "node", write: false });
globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;
const store = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
import { tinyJpeg, progressiveJpeg } from "./test-fixtures.mjs";

const note = (over = {}) => ({ id: crypto.randomUUID(), day: "2026-11-05", merchant: "Café", category: "Restauration", gross: 1250, vat: 114, memo: "", ...over });

test("Enregistrer, relire, modifier et supprimer une note avec ses justificatifs", async () => {
  await store.removeAll();
  const a = note(), b = note({ day: "2026-11-20", merchant: "Taxi" });
  await store.saveExpense(a, [tinyJpeg, progressiveJpeg]);
  await store.saveExpense(b, [tinyJpeg]);
  const list = await store.listExpenses();
  assert.deepEqual(list.map((r) => r.merchant), ["Taxi", "Café"]); // plus récente d'abord
  assert.deepEqual(await store.getPictures(a.id), [tinyJpeg, progressiveJpeg]); // octets identiques
  await store.saveExpense({ ...a, merchant: "Café modifié" }, [progressiveJpeg]);
  assert.equal((await store.listExpenses()).find((r) => r.id === a.id).merchant, "Café modifié");
  assert.deepEqual(await store.getPictures(a.id), [progressiveJpeg]); // remplacés, pas cumulés
  await store.removeExpense(a.id);
  assert.equal((await store.listExpenses()).length, 1);
  assert.deepEqual(await store.getPictures(a.id), []);
});

test("Un justificatif invalide n'écrit rien (tout ou rien)", async () => {
  await store.removeAll();
  await assert.rejects(store.saveExpense(note(), [tinyJpeg, "data:image/png;base64,AAAA"]), /invalide/);
  assert.equal((await store.listExpenses()).length, 0);
});

test("État du stockage : nombre de notes et taille des justificatifs", async () => {
  await store.removeAll();
  await store.saveExpense(note(), [tinyJpeg, tinyJpeg]);
  const s = await store.status();
  assert.equal(s.notes, 1);
  assert.equal(s.bytes, 2 * Buffer.from(tinyJpeg.split(",")[1], "base64").length);
  assert.equal(s.persisted, null); // pas de navigator.storage sous Node
  assert.equal(await store.requestPersistence(), null);
});

test("Sauvegarde puis restauration dans une base vide", async () => {
  await store.removeAll();
  await store.saveExpense(note({ merchant: "Hôtel", category: "Hébergement" }), [progressiveJpeg]);
  await store.saveExpense(note({ merchant: "Péage", category: "Transport" }), [tinyJpeg]);
  const file = JSON.stringify(await store.backup());
  await store.removeAll();
  assert.equal(await store.restore(file), 2);
  const list = await store.listExpenses();
  assert.deepEqual(list.map((r) => r.merchant).sort(), ["Hôtel", "Péage"]);
  assert.deepEqual(await store.getPictures(list.find((r) => r.merchant === "Hôtel").id), [progressiveJpeg]);
});

test("Restauration : un seul élément invalide refuse tout le fichier sans rien écrire", async () => {
  await store.removeAll();
  const good = { ...note(), images: [tinyJpeg] };
  const wrap = (expenses) => JSON.stringify({ app: "epifrais", version: 1, exportedAt: "x", expenses });
  const bad = {
    "TVA > TTC": { ...good, id: crypto.randomUUID(), vat: 99999 },
    "catégorie inconnue": { ...good, id: crypto.randomUUID(), category: "Cadeaux" },
    "date impossible": { ...good, id: crypto.randomUUID(), day: "2026-02-31" },
    "sans justificatif": { ...good, id: crypto.randomUUID(), images: [] },
    "identifiant forgé": { ...good, id: "../../etc" },
    "image non JPEG": { ...good, id: crypto.randomUUID(), images: ["data:image/png;base64,AAAA"] },
    "montant décimal": { ...good, id: crypto.randomUUID(), gross: 12.5 },
  };
  for (const [name, item] of Object.entries(bad))
    await assert.rejects(store.restore(wrap([good, item])), /invalide/, name);
  await assert.rejects(store.restore("pas du json"), /invalide/);
  await assert.rejects(store.restore(JSON.stringify({ app: "autre", version: 1, expenses: [] })), /invalide/);
  assert.equal((await store.listExpenses()).length, 0); // le premier élément valide n'a pas été écrit
});
