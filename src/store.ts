// Stockage des notes de frais et des justificatifs SUR L'APPAREIL (IndexedDB).
// Rien de ce module ne contacte le serveur. Importable en Node pour les tests
// (aucun accès à indexedDB, document ou navigator au chargement du module).
import { cats, type Expense } from "./ledger";

const DB_NAME = "epifrais";
const DB_VERSION = 1;
const JPEG = "data:image/jpeg;base64,";
const MAX_PAGES = 8;

export interface StoreStatus {
  notes: number;
  bytes: number; // taille des justificatifs
  persisted: boolean | null; // null : API indisponible
  quota: number | null; // octets autorisés au site, estimation du navigateur
}
export interface Backup {
  app: "epifrais";
  version: 1;
  exportedAt: string;
  expenses: (Expense & { images: string[] })[];
}

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) return reject(new Error("Le stockage de l’appareil est indisponible (navigation privée ?)."));
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("expenses", { keyPath: "id" });
      db.createObjectStore("pictures", { keyPath: "id" });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        opening = undefined;
      };
      resolve(req.result);
    };
    req.onerror = () => reject(new Error("Le stockage de l’appareil est indisponible (navigation privée ?)."));
    req.onblocked = () => reject(new Error("Fermez les autres onglets ÉpiFrais puis réessayez."));
  }).catch((e) => {
    opening = undefined;
    throw e;
  });
  return opening;
}

/** Exécute `work` dans UNE transaction ; résout quand elle est validée (tout ou rien). */
async function transact<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    let result: T;
    const tx = db.transaction(stores, mode);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(
        tx.error?.name === "QuotaExceededError"
          ? new Error("Espace de stockage de l’appareil plein. Libérez de la place ou supprimez d’anciennes dépenses.")
          : (tx.error ?? new Error("Enregistrement annulé.")),
      );
    Promise.resolve(work(tx)).then((r) => (result = r), (e) => { try { tx.abort(); } catch { /* déjà terminée */ } reject(e); });
  });
}
const wrap = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// --- conversions data URL <-> Blob (sans fetch : compatible CSP connect-src 'self') ---
export function toBlob(dataUrl: string): Blob {
  if (!dataUrl.startsWith(JPEG)) throw new Error("Justificatif invalide.");
  const bin = atob(dataUrl.slice(JPEG.length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "image/jpeg" });
}
export async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return JPEG + btoa(bin);
}

// --- notes ---
const byDate = (a: Expense, b: Expense) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.id < b.id ? 1 : -1);
export async function listExpenses(): Promise<Expense[]> {
  const rows = await transact(["expenses"], "readonly", (tx) => wrap<Expense[]>(tx.objectStore("expenses").getAll()));
  return rows.sort(byDate);
}
export async function getPictures(id: string): Promise<string[]> {
  const rec = await transact(["pictures"], "readonly", (tx) => wrap<{ blobs: Blob[] } | undefined>(tx.objectStore("pictures").get(id)));
  return Promise.all((rec?.blobs ?? []).map(toDataUrl));
}
/** Note + justificatifs dans une seule transaction : jamais l'un sans l'autre. */
export async function saveExpense(expense: Expense, pictures: string[]): Promise<void> {
  const blobs = pictures.map(toBlob); // valide avant toute écriture
  const meta: Expense = { id: expense.id, day: expense.day, merchant: expense.merchant, category: expense.category, gross: expense.gross, vat: expense.vat, memo: expense.memo };
  await transact(["expenses", "pictures"], "readwrite", (tx) => {
    tx.objectStore("expenses").put(meta);
    tx.objectStore("pictures").put({ id: expense.id, blobs });
  });
}
export async function removeExpense(id: string): Promise<void> {
  await transact(["expenses", "pictures"], "readwrite", (tx) => {
    tx.objectStore("expenses").delete(id);
    tx.objectStore("pictures").delete(id);
  });
}
export async function removeAll(): Promise<void> {
  await transact(["expenses", "pictures"], "readwrite", (tx) => {
    tx.objectStore("expenses").clear();
    tx.objectStore("pictures").clear();
  });
}

// --- état et autorisation de stockage ---
export async function status(): Promise<StoreStatus> {
  const [notes, bytes] = await transact(["expenses", "pictures"], "readonly", async (tx) => {
    const n = await wrap<number>(tx.objectStore("expenses").count());
    let size = 0;
    await new Promise<void>((resolve, reject) => {
      const cursor = tx.objectStore("pictures").openCursor();
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return resolve();
        for (const b of c.value.blobs as Blob[]) size += b.size;
        c.continue();
      };
    });
    return [n, size] as const;
  });
  const manager = globalThis.navigator?.storage;
  let quota: number | null = null;
  try { quota = (await manager?.estimate?.())?.quota ?? null; } catch { /* estimation indisponible */ }
  let persisted: boolean | null = null;
  try { persisted = (await manager?.persisted?.()) ?? null; } catch { /* idem */ }
  return { notes, bytes, persisted, quota };
}
/** Demande au navigateur de ne jamais effacer ces données de lui-même. Le navigateur décide. */
export async function requestPersistence(): Promise<boolean | null> {
  const manager = globalThis.navigator?.storage;
  if (!manager?.persist) return null;
  try { return await manager.persist(); } catch { return false; }
}

// --- sauvegarde / restauration (fichier JSON) ---
export function validateExpense(x: unknown): Expense & { images: string[] } {
  const e = x as Record<string, unknown>;
  const text = (v: unknown, max: number, min = 0) => typeof v === "string" && v.length >= min && v.length <= max;
  const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().slice(0, 10) === v;
  const ok =
    e && typeof e === "object" &&
    typeof e["id"] === "string" && /^[0-9a-f-]{36}$/.test(e["id"] as string) &&
    text(e["merchant"], 100, 1) && (e["merchant"] as string).trim() !== "" &&
    isDay(e["day"]) && cats.includes(e["category"] as string) &&
    Number.isSafeInteger(e["gross"]) && (e["gross"] as number) > 0 && (e["gross"] as number) <= 999999999 &&
    Number.isSafeInteger(e["vat"]) && (e["vat"] as number) >= 0 && (e["vat"] as number) <= (e["gross"] as number) &&
    text(e["memo"], 500) &&
    Array.isArray(e["images"]) && e["images"].length > 0 && e["images"].length <= MAX_PAGES &&
    (e["images"] as unknown[]).every((v) => typeof v === "string" && v.startsWith(JPEG) && /^[A-Za-z0-9+/]+={0,2}$/.test(v.slice(JPEG.length)));
  if (!ok) throw new Error("Fichier de sauvegarde invalide.");
  return { id: e["id"], day: e["day"], merchant: (e["merchant"] as string).trim(), category: e["category"], gross: e["gross"], vat: e["vat"], memo: e["memo"], images: e["images"] } as Expense & { images: string[] };
}
export async function backup(): Promise<Backup> {
  const rows = await listExpenses();
  return { app: "epifrais", version: 1, exportedAt: new Date().toISOString(), expenses: await Promise.all(rows.map(async (r) => ({ ...r, images: await getPictures(r.id) }))) };
}
/** Restaure sans rien écraser de façon silencieuse : une note déjà présente est remplacée par celle du fichier. */
export async function restore(json: string): Promise<number> {
  let data: Backup;
  try { data = JSON.parse(json); } catch { throw new Error("Fichier de sauvegarde invalide."); }
  if (!data || data.app !== "epifrais" || data.version !== 1 || !Array.isArray(data.expenses) || data.expenses.length > 20000) throw new Error("Fichier de sauvegarde invalide.");
  const rows = data.expenses.map(validateExpense); // tout est validé AVANT la première écriture
  const prepared = rows.map((r) => ({ meta: { id: r.id, day: r.day, merchant: r.merchant, category: r.category, gross: r.gross, vat: r.vat, memo: r.memo }, blobs: r.images.map(toBlob) }));
  await transact(["expenses", "pictures"], "readwrite", (tx) => {
    for (const p of prepared) {
      tx.objectStore("expenses").put(p.meta);
      tx.objectStore("pictures").put({ id: p.meta.id, blobs: p.blobs });
    }
  });
  return rows.length;
}
