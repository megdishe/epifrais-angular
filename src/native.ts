import { t } from "./i18n";
// Fonctions propres à l'application native, avec repli pour le navigateur de développement.
import { Capacitor } from "@capacitor/core";
import type { FileDriver } from "./fs";

export const isNative = () => Capacitor.isNativePlatform();

/** Ouvre la feuille de partage iOS (Fichiers, AirDrop, Mail…) sur un fichier de l'app. */
export async function shareFile(fs: FileDriver, path: string, title: string): Promise<void> {
  if (isNative()) {
    const { Share } = await import("@capacitor/share");
    const url = await fs.uri(path);
    if (!url) throw new Error(t("Fichier introuvable."));
    try { await Share.share({ title, url, dialogTitle: title }); }
    catch (e) { if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e; }
    return;
  }
  const bytes = await fs.read(path);
  if (!bytes) throw new Error(t("Fichier introuvable."));
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const a = Object.assign(document.createElement("a"), { href: url, download: path.split("/").pop() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function openUrl(url: string): Promise<void> {
  if (isNative()) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
  } else window.open(url, "_blank", "noopener");
}
