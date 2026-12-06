# Outlay

Application web (Angular) pour scanner des justificatifs et préparer des notes de frais.
Les données restent sur l'appareil (stockage du navigateur) : pas de compte, pas de serveur.

L'application iPhone native (Capacitor, scanner VisionKit, achat intégré, publicité) vit sur la branche
`feat/scan-natif-i18n`.

- **Archives et exports** : archiver par année, exporter en ZIP, PDF ou CSV, restaurer depuis un export
  (ZIP ou ancienne sauvegarde JSON).
- **OCR local** : la lecture du texte se fait dans le navigateur (Tesseract), aucune image n'est envoyée.

## Développement
```
npm ci
npm test                # logique de stockage, quota, archives, ZIP, restauration, pilote IndexedDB
npm run build           # compile l'app web
npm run build:web       # idem, avec des chemins relatifs (sortie : dist/app/browser)
npm run deploy:free     # build:web puis déploiement sur Cloudflare Pages
```

## Déploiement
- **GitHub Pages** : automatique à chaque push sur `main` (`.github/workflows/pages.yml`), pages légales à la racine
  et app web sous `/app/`.
- **Cloudflare Pages** : `npm run deploy:free` (projet `epicraft-outlay`). Une fois : `npx wrangler login`
  (ou variables `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`), puis
  `npx wrangler pages project create epicraft-outlay --production-branch=main`.

Architecture : `src/vault.ts` (fichiers JPEG + index atomique + quota), `src/archive.ts` (ZIP en flux, restauration),
`src/fs.ts` (pilote de fichiers : IndexedDB, ou mémoire pour les tests), `src/main.ts`.
