// Accès aux fichiers de l'appareil, derrière une interface minimale pour pouvoir
// tester toute la logique sans navigateur (pilote en mémoire).
export interface FileDriver {
  /** Contenu entier, ou null si le fichier n'existe pas. */
  read(path: string): Promise<Uint8Array | null>;
  /** Lecture partielle (restauration d'une grosse archive sans tout charger en mémoire). */
  readRange(path: string, offset: number, length: number): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  append(path: string, data: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Supprime un fichier ou un dossier (récursif) ; sans erreur s'il n'existe pas. */
  remove(path: string): Promise<void>;
  size(path: string): Promise<number | null>;
  list(dir: string): Promise<string[]>;
  /** URI exploitable par la feuille de partage ; null pour le pilote mémoire. */
  uri(path: string): Promise<string | null>;
}

export const toBase64 = (bytes: Uint8Array): string => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
export const fromBase64 = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** Pilote mémoire : tests unitaires. */
export class MemoryDriver implements FileDriver {
  files = new Map<string, Uint8Array>();
  /** Simule un disque plein au-delà de ce nombre total d'octets. */
  capacity = Infinity;
  private total() {
    let n = 0;
    for (const v of this.files.values()) n += v.length;
    return n;
  }
  async read(p: string) { const v = this.files.get(p); return v ? v.slice() : null; }
  async readRange(p: string, offset: number, length: number) {
    const v = this.files.get(p);
    if (!v) throw new Error("Fichier introuvable.");
    return v.slice(offset, offset + length);
  }
  async write(p: string, d: Uint8Array) {
    if (this.total() - (this.files.get(p)?.length ?? 0) + d.length > this.capacity) throw new Error("No space left on device");
    this.files.set(p, d.slice());
  }
  async append(p: string, d: Uint8Array) {
    const old = this.files.get(p) ?? new Uint8Array(0);
    if (this.total() + d.length > this.capacity) throw new Error("No space left on device");
    const n = new Uint8Array(old.length + d.length);
    n.set(old); n.set(d, old.length);
    this.files.set(p, n);
  }
  async rename(a: string, b: string) {
    const v = this.files.get(a);
    if (!v) throw new Error("Fichier introuvable.");
    this.files.delete(a); this.files.set(b, v);
  }
  async remove(p: string) {
    for (const k of [...this.files.keys()]) if (k === p || k.startsWith(p + "/")) this.files.delete(k);
  }
  async size(p: string) { return this.files.get(p)?.length ?? null; }
  async list(dir: string) {
    const out = new Set<string>();
    for (const k of this.files.keys()) if (k.startsWith(dir + "/")) out.add(k.slice(dir.length + 1).split("/")[0]);
    return [...out];
  }
  async uri() { return null; }
}

/**
 * Pilote réel : fichiers stockés dans IndexedDB, sur l'appareil, sans serveur.
 * Une entrée par fichier (clé = chemin, valeur = Blob) : l'ajout (append) et la lecture partielle
 * (readRange) ne chargent pas tout le fichier en mémoire. `factory` ne sert qu'aux tests.
 */
export async function webDriver(factory: IDBFactory = indexedDB): Promise<FileDriver> {
  const STORE = "files";
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = factory.open("outlay-files", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("Stockage indisponible."));
    open.onblocked = () => reject(new Error("Stockage indisponible."));
  });
  const fail = (e: unknown) => {
    const name = (e as DOMException | undefined)?.name;
    return name === "QuotaExceededError" ? new Error("No space left on device") : ((e as Error) ?? new Error("Stockage indisponible."));
  };
  /** Exécute `work` dans une transaction ; le résultat n'est rendu qu'une fois la transaction validée. */
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (v: T) => void) => void): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      let result!: T;
      const tx = db.transaction(STORE, mode);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(fail(tx.error));
      tx.onabort = () => reject(fail(tx.error));
      work(tx.objectStore(STORE), (v) => (result = v));
    });
  const under = (path: string) => IDBKeyRange.bound(path + "/", path + "/\uffff");
  const missing = () => new Error("Fichier introuvable.");
  const blobOf = (data: Uint8Array) => new Blob([data as BlobPart]);
  const getBlob = (path: string) =>
    run<Blob | undefined>("readonly", (st, done) => {
      st.get(path).onsuccess = (ev) => done((ev.target as IDBRequest<Blob | undefined>).result);
    });
  return {
    async read(path) {
      const b = await getBlob(path);
      return b ? new Uint8Array(await b.arrayBuffer()) : null;
    },
    async readRange(path, offset, length) {
      const b = await getBlob(path);
      if (!b) throw missing();
      return new Uint8Array(await b.slice(offset, offset + length).arrayBuffer());
    },
    write: (path, data) => run<void>("readwrite", (st) => void st.put(blobOf(data), path)),
    append: (path, data) =>
      run<void>("readwrite", (st) => {
        st.get(path).onsuccess = (ev) => {
          const old = (ev.target as IDBRequest<Blob | undefined>).result;
          st.put(new Blob(old ? [old, data as BlobPart] : [data as BlobPart]), path);
        };
      }),
    async rename(from, to) {
      let found = true;
      await run<void>("readwrite", (st) => {
        st.get(from).onsuccess = (ev) => {
          const b = (ev.target as IDBRequest<Blob | undefined>).result;
          if (!b) { found = false; return; }
          st.put(b, to); // écrase la destination
          st.delete(from);
        };
      });
      if (!found) throw missing();
    },
    remove: (path) =>
      run<void>("readwrite", (st) => {
        st.delete(path);
        st.delete(under(path));
      }),
    async size(path) {
      return (await getBlob(path))?.size ?? null;
    },
    list: (dir) =>
      run<string[]>("readonly", (st, done) => {
        const out = new Set<string>();
        const range = dir ? under(dir) : undefined;
        st.openKeyCursor(range).onsuccess = (ev) => {
          const cur = (ev.target as IDBRequest<IDBCursor | null>).result;
          if (!cur) { done([...out]); return; }
          const key = String(cur.key);
          out.add((dir ? key.slice(dir.length + 1) : key).split("/")[0]);
          cur.continue();
        };
      }),
    async uri() { return null; },
  };
}
