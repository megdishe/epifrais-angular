// Lecture de texte locale : Apple Vision sur iPhone, Tesseract (dans le navigateur) sinon.
import { registerPlugin } from "@capacitor/core";
import { isNative } from "./native";
import { rowsFromBoxes, Box } from "./receipt";

interface ReceiptOCRPlugin { recognize(o: { image: string }): Promise<{ lines: Box[] }> }
const Vision = registerPlugin<ReceiptOCRPlugin>("ReceiptOCR");

type OCRClient = Pick<typeof import("tesseract.js"), "createWorker">;
let client: Promise<OCRClient> | undefined;
function loadTesseract(): Promise<OCRClient> {
  if (client) return client;
  client = new Promise<OCRClient>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("ocr/client.js", document.baseURI).href;
    script.onload = () => {
      const c = (window as Window & { Tesseract?: OCRClient }).Tesseract;
      if (c?.createWorker) resolve(c);
      else reject(new Error("OCR indisponible."));
    };
    script.onerror = () => reject(new Error("OCR indisponible."));
    document.head.append(script);
  });
  client.catch(() => (client = undefined));
  return client;
}

/** Lit une image (data URL JPEG) et renvoie les lignes de texte dans l'ordre de lecture. */
export async function readLines(image: string, progress: (pct: number) => void = () => {}): Promise<string[]> {
  if (isNative()) {
    const { lines } = await Vision.recognize({ image });
    return rowsFromBoxes(lines);
  }
  const { createWorker } = await loadTesseract();
  const worker = await createWorker("fra", 1, {
    workerPath: new URL("ocr/worker.js", document.baseURI).href,
    corePath: new URL("ocr/core.js", document.baseURI).href,
    langPath: new URL("ocr", document.baseURI).href,
    workerBlobURL: false,
    logger: (m) => { if (m.status === "recognizing text") progress(Math.round(100 * m.progress)); },
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text.split("\n");
  } finally {
    await worker.terminate();
  }
}
