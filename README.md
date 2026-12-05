# ÉpiFrais

Application iPhone (Capacitor + Angular) pour scanner des justificatifs et préparer des notes de frais.
Les données restent sur l'appareil : pas de compte, pas de serveur.

- **Gratuit** : 500 Mo, publicité (AdMob, avec consentement).
- **Abonnement annuel** (achat intégré Apple) : stockage illimité (dans la limite de l'iPhone), sans publicité.
- **Archives et exports** : archiver par année, exporter en ZIP, PDF ou CSV, restaurer depuis un export
  (ZIP ou ancienne sauvegarde JSON de la version web).

## Développement
```
npm ci
npm test                # logique de stockage, quota, archives, ZIP, restauration
npm run build           # compile l'app web
npm run ios:sync        # build + cap sync ios (Node >= 24)
npm run ios:open        # ouvre Xcode
npm run release:check   # refuse la publication avec des identifiants de test
```

Architecture : `src/vault.ts` (fichiers JPEG + index atomique + quota), `src/archive.ts` (ZIP en flux, restauration),
`src/fs.ts` (pilote de fichiers : Capacitor ou mémoire pour les tests), `src/billing.ts`, `src/ads.ts`, `src/main.ts`.

Publication : voir [docs/PUBLICATION.md](docs/PUBLICATION.md).
