// Accès aux fichiers de l'appareil, derrière une interface minimale pour pouvoir
// tester toute la logique sans iPhone (pilote en mémoire) et sans dépendre du plugin.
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

/** Pilote réel : dossier « Documents » de l'app (visible dans Fichiers > Sur mon iPhone > ÉpiFrais). */
export async function capacitorDriver(): Promise<FileDriver> {
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const directory = Directory.Documents;
  const exists = (e: unknown) => /not exist|no such|not found|does not/i.test(String((e as Error)?.message ?? e));
  const ensureParent = async (path: string) => {
    const i = path.lastIndexOf("/");
    if (i > 0) await Filesystem.mkdir({ path: path.slice(0, i), directory, recursive: true }).catch(() => undefined);
  };
  return {
    async read(path) {
      try { return fromBase64((await Filesystem.readFile({ path, directory })).data as string); }
      catch (e) { if (exists(e)) return null; throw e; }
    },
    async readRange(path, offset, length) {
      const r = await Filesystem.readFile({ path, directory, offset, length });
      return fromBase64(r.data as string);
    },
    async write(path, data) {
      await ensureParent(path);
      await Filesystem.writeFile({ path, directory, data: toBase64(data), recursive: true });
    },
    async append(path, data) {
      await ensureParent(path);
      await Filesystem.appendFile({ path, directory, data: toBase64(data) });
    },
    async rename(from, to) {
      await ensureParent(to);
      await Filesystem.deleteFile({ path: to, directory }).catch(() => undefined); // rename natif refuse d'écraser
      await Filesystem.rename({ from, to, directory, toDirectory: directory });
    },
    async remove(path) {
      try {
        const s = await Filesystem.stat({ path, directory });
        if (s.type === "directory") await Filesystem.rmdir({ path, directory, recursive: true });
        else await Filesystem.deleteFile({ path, directory });
      } catch (e) { if (!exists(e)) throw e; }
    },
    async size(path) {
      try { return (await Filesystem.stat({ path, directory })).size; }
      catch (e) { if (exists(e)) return null; throw e; }
    },
    async list(dir) {
      try { return (await Filesystem.readdir({ path: dir, directory })).files.map((f) => f.name); }
      catch (e) { if (exists(e)) return []; throw e; }
    },
    async uri(path) { return (await Filesystem.getUri({ path, directory })).uri; },
  };
}
