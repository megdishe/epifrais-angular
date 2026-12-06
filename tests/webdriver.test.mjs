import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { load } from "./helpers.mjs";
import { jpegA, jpegB, note, id } from "./fixtures.mjs";

// Dans un navigateur IDBKeyRange est global ; Node n'en a pas.
globalThis.IDBKeyRange = IDBKeyRange;
const { webDriver } = await load("src/fs.ts");
const { Vault, FREE_LIMIT } = await load("src/vault.ts");
const bytes = (...n) => Uint8Array.from(n);
const fresh = async () => webDriver(new IDBFactory());

test("écrit, relit et signale l'absence par null", async () => {
  const fs = await fresh();
  assert.equal(await fs.read("a/b.bin"), null);
  assert.equal(await fs.size("a/b.bin"), null);
  await fs.write("a/b.bin", bytes(1, 2, 3));
  assert.deepEqual(await fs.read("a/b.bin"), bytes(1, 2, 3));
  assert.equal(await fs.size("a/b.bin"), 3);
  await fs.write("a/b.bin", bytes(9));
  assert.deepEqual(await fs.read("a/b.bin"), bytes(9), "écrase le contenu précédent");
});

test("append crée le fichier puis ajoute à la suite ; readRange lit une tranche", async () => {
  const fs = await fresh();
  await fs.append("x.zip", bytes(1, 2));
  await fs.append("x.zip", bytes(3, 4, 5));
  assert.deepEqual(await fs.read("x.zip"), bytes(1, 2, 3, 4, 5));
  assert.deepEqual(await fs.readRange("x.zip", 1, 3), bytes(2, 3, 4));
  assert.deepEqual(await fs.readRange("x.zip", 3, 100), bytes(4, 5));
  await assert.rejects(fs.readRange("absent", 0, 1), /introuvable/i);
});

test("rename déplace, écrase la destination et refuse une source absente", async () => {
  const fs = await fresh();
  await fs.write("i.tmp", bytes(7));
  await fs.write("i.json", bytes(1));
  await fs.rename("i.tmp", "i.json");
  assert.deepEqual(await fs.read("i.json"), bytes(7));
  assert.equal(await fs.read("i.tmp"), null);
  await assert.rejects(fs.rename("nope", "ailleurs"), /introuvable/i);
  assert.equal(await fs.read("ailleurs"), null, "rien n'est créé");
});

test("remove supprime un fichier ou un dossier entier, sans toucher aux voisins ni échouer si absent", async () => {
  const fs = await fresh();
  await fs.write("d/1.jpg", bytes(1));
  await fs.write("d/sous/2.jpg", bytes(2));
  await fs.write("d2/3.jpg", bytes(3));
  await fs.write("d", bytes(4));
  await fs.remove("d");
  assert.equal(await fs.read("d"), null);
  assert.equal(await fs.read("d/1.jpg"), null);
  assert.equal(await fs.read("d/sous/2.jpg"), null);
  assert.deepEqual(await fs.read("d2/3.jpg"), bytes(3), "d2 n'est pas un sous-dossier de d");
  await fs.remove("n'existe/pas");
});

test("list renvoie les entrées directes, une seule fois chacune", async () => {
  const fs = await fresh();
  await fs.write("pics/a/1.jpg", bytes(1));
  await fs.write("pics/a/2.jpg", bytes(2));
  await fs.write("pics/b/1.jpg", bytes(3));
  await fs.write("pics2/c.jpg", bytes(4));
  assert.deepEqual((await fs.list("pics")).sort(), ["a", "b"]);
  assert.deepEqual(await fs.list("vide"), []);
  assert.deepEqual((await fs.list("pics/a")).sort(), ["1.jpg", "2.jpg"]);
  assert.deepEqual((await fs.list("")).sort(), ["pics", "pics2"]);
});

test("uri est null : le partage passe par un téléchargement", async () => {
  const fs = await fresh();
  await fs.write("e.pdf", bytes(1));
  assert.equal(await fs.uri("e.pdf"), null);
});

test("les fichiers survivent à la réouverture de la base", async () => {
  const factory = new IDBFactory();
  const a = await webDriver(factory);
  await a.write("keep.bin", bytes(4, 2));
  const b = await webDriver(factory);
  assert.deepEqual(await b.read("keep.bin"), bytes(4, 2));
});

test("le coffre fonctionne de bout en bout sur ce pilote (enregistrer, relire, supprimer, redémarrer)", async () => {
  const factory = new IDBFactory();
  const v = new Vault(await webDriver(factory), async () => FREE_LIMIT);
  await v.save(note(1), [jpegA]);
  await v.save(note(2, { day: "2026-05-02" }), [jpegA, jpegB]);
  assert.deepEqual((await v.list()).map((n) => n.id), [id(2), id(1)]);
  assert.deepEqual((await v.pictures(id(2)))[1], jpegB);
  const v2 = new Vault(await webDriver(factory), async () => FREE_LIMIT);
  assert.equal((await v2.list()).length, 2, "relu après redémarrage");
  assert.equal((await v2.usage()).bytes > 0, true);
  await v2.remove(id(1));
  assert.deepEqual((await v2.list()).map((n) => n.id), [id(2)]);
});
