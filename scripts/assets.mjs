// Copie les ressources OCR (Tesseract, langue française) dans public/ avant la compilation.
// Elles sont embarquées dans l'application : l'OCR fonctionne hors connexion.
import { mkdirSync, copyFileSync } from "node:fs";
mkdirSync("public/ocr", { recursive: true });
for (const [a, b] of Object.entries({
  "tesseract.js/dist/tesseract.min.js": "client.js",
  "tesseract.js/dist/worker.min.js": "worker.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js": "core.js",
  "@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz": "fra.traineddata.gz",
}))
  copyFileSync("node_modules/" + a, "public/ocr/" + b);
