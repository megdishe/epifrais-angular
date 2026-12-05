// Refuse une publication tant que des valeurs de test ou d'exemple subsistent.
import { readFileSync } from "node:fs";
const cfg = readFileSync("src/config.ts", "utf8");
const plist = readFileSync("ios/App/App/Info.plist", "utf8");
const problems = [];
if (/testing:\s*true/.test(cfg)) problems.push("src/config.ts : ads.testing est à true (publicités factices).");
if (cfg.includes("ca-app-pub-3940256099942544")) problems.push("src/config.ts : identifiant de bannière AdMob = identifiant de TEST de Google.");
if (plist.includes("ca-app-pub-3940256099942544")) problems.push("ios/App/App/Info.plist : GADApplicationIdentifier = identifiant de TEST de Google.");
if (!/<key>SKAdNetworkItems<\/key>/.test(plist)) problems.push("Info.plist : SKAdNetworkItems absent.");
if (problems.length) {
  console.error("Publication impossible :\n - " + problems.join("\n - "));
  process.exit(1);
}
console.log("Contrôle de publication : OK (reste à vérifier docs/PUBLICATION.md).");
