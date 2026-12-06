import { t } from "./i18n";
import type { FileDriver } from "./fs";

/** Télécharge un fichier de l'app (export, archive, PDF) via le navigateur. */
export async function shareFile(fs: FileDriver, path: string, _title: string): Promise<void> {
  const bytes = await fs.read(path);
  if (!bytes) throw new Error(t("Fichier introuvable."));
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const a = Object.assign(document.createElement("a"), { href: url, download: path.split("/").pop() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function openUrl(url: string): Promise<void> {
  window.open(url, "_blank", "noopener");
}
