// Scanner de documents natif (VisionKit) : détection automatique du ticket, cadrage et redressement.
import { isNative } from "./native";

export const canScan = () => isNative();

/** Ouvre la caméra de numérisation ; renvoie les pages en Blob JPEG (vide si annulé). */
export async function scanPages(max: number): Promise<Blob[]> {
  const { DocumentScanner, ResponseType, ScanDocumentResponseStatus } = await import("@capgo/capacitor-document-scanner");
  const res = await DocumentScanner.scanDocument({
    responseType: ResponseType.Base64,
    maxNumDocuments: max,
    letUserAdjustCrop: true,
    croppedImageQuality: 90,
  });
  if (res.status === ScanDocumentResponseStatus.Cancel) return [];
  const out: Blob[] = [];
  for (const b64 of res.scannedImages ?? []) {
    const url = b64.startsWith("data:") ? b64 : `data:image/jpeg;base64,${b64}`;
    out.push(await (await fetch(url)).blob());
  }
  return out;
}
