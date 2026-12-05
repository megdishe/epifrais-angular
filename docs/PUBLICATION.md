# Publier ÉpiFrais sur l'App Store

État du code : l'application compile et sa logique de stockage, d'archives, d'export et de restauration est testée
(`npm test`, plus un parcours dans Chromium). **Ce qui n'a jamais été exécuté** : le build Xcode, l'installation sur iPhone,
les achats StoreKit, les bannières AdMob, les fenêtres de consentement (UMP) et de suivi (ATT), le partage iOS.
Un premier passage sur un vrai iPhone (et en TestFlight) est indispensable avant toute soumission.

## 0. Envoyer une première version sur TestFlight (sans Mac)
Le workflow `.github/workflows/testflight.yml` compile l'app sur un Mac de GitHub et l'envoie à TestFlight. Il n'a **jamais
été exécuté** : prévoyez un ou deux essais pour corriger d'éventuelles erreurs de signature ou de compilation (le journal
de l'onglet Actions les montre).

1. Compte Apple Developer actif ; noter l'**identifiant d'équipe** (developer.apple.com > Membership).
2. App Store Connect > Apps > « + » : créer l'app avec l'identifiant de bundle `fr.epicraft.epifrais` (à enregistrer
   d'abord dans Certificates, Identifiers & Profiles > Identifiers si besoin).
3. App Store Connect > Utilisateurs et accès > Intégrations > clé d'API : créer une clé avec le rôle **Admin** (nécessaire
   pour que la signature automatique crée les certificats). Télécharger le fichier `.p8` (une seule fois) ; noter
   l'identifiant de la clé et l'identifiant de l'émetteur.
4. GitHub > dépôt > Settings > Secrets and variables > Actions > New repository secret :
   - `APPLE_TEAM_ID` : identifiant d'équipe ;
   - `APPSTORE_KEY_ID` et `APPSTORE_ISSUER_ID` ;
   - `APPSTORE_KEY_P8_BASE64` : contenu du `.p8` encodé en base64 (`base64 -i AuthKey_XXXX.p8 | pbcopy` sur Mac,
     `base64 -w0 AuthKey_XXXX.p8` sous Linux).
   Ne collez jamais ces valeurs dans une conversation ni dans le dépôt.
5. GitHub > Actions > TestFlight > Run workflow. Après quelques minutes, la version apparaît dans App Store Connect >
   TestFlight (traitement Apple : 10 à 30 minutes). Ajoutez-vous comme testeur interne et installez via l'app TestFlight.
6. Pour tester l'abonnement : créez le produit d'abonnement (étape 3 ci-dessous), puis utilisez un **compte testeur
   sandbox** (App Store Connect > Utilisateurs et accès > Sandbox). Les publicités de cette version sont des pubs de test
   Google, normales avant la publication.

À regarder en premier sur l'iPhone : la lecture OCR (elle utilise un Web Worker dont le chargement depuis l'app n'a pas pu
être vérifié ici ; en cas d'échec la saisie manuelle reste possible), la place de la bannière par rapport à la barre
d'onglets, la feuille de partage pour les PDF et ZIP, puis la liste de la section 4.

## 1. Comptes à ouvrir (par vous)
- **Apple Developer Program** (99 €/an) au nom d'EPICRAFT FRANCE (numéro D-U-N-S demandé pour une société).
- **AdMob** (admob.google.com) : créer l'app iOS « ÉpiFrais » et une unité « Bannière ».
- Un Mac avec **Xcode 16 ou plus récent**.

## 2. À remplacer dans le code
| Où | Quoi |
|---|---|
| `src/config.ts` → `ads.banner` | identifiant d'unité bannière AdMob réel ; passer `ads.testing` à `false` |
| `ios/App/App/Info.plist` → `GADApplicationIdentifier` | identifiant d'application AdMob réel (`ca-app-pub-…~…`) |
| `ios/App/App/Info.plist` → `SKAdNetworkItems` | liste complète des identifiants fournie par Google (la liste actuelle n'en contient qu'un) |
| `src/config.ts` → `subscriptionId` | identifiant du produit créé à l'étape 3 |
| `src/config.ts` → `legal.*` | URL réelles des pages légales (étape 5) |
| Xcode → cible App → Signing | votre équipe Apple ; le bundle id est `fr.epicraft.epifrais` |

`npm run release:check` échoue tant que les identifiants de test Google sont présents.

## 3. App Store Connect
1. Créer l'app (bundle id `fr.epicraft.epifrais`).
2. **Abonnement** : groupe d'abonnements, produit annuel (identifiant = `subscriptionId`), prix (la page des conditions
   mentionne « le prix affiché dans l'application fait foi »), nom et description localisés en français.
3. **Contrat « Apps payantes »** + coordonnées bancaires et fiscales (obligatoires pour vendre un abonnement).
4. **App Privacy (étiquettes)** : à renseigner d'après la politique de confidentialité. Avec AdMob et suivi activé :
   identifiant de l'appareil / données publicitaires **utilisés pour le suivi**, données de diagnostic et d'usage ; rien
   d'autre n'est collecté par ÉpiFrais. Vérifiez contre la documentation AdMob à jour.
5. Lien « Politique de confidentialité » et lien de « Support » obligatoires.
6. Questionnaire de classification d'âge, captures d'écran iPhone, description, mots-clés.
7. **Notes pour l'examinateur** : indiquer que l'abonnement se teste via un compte sandbox, que les données restent sur
   l'appareil, et que la publicité demande le consentement au premier lancement.

## 4. Vérifications sur iPhone (liste de contrôle)
- [ ] Prise de photo (autorisation caméra) et import depuis Photos ; lecture OCR hors ligne (mode avion).
- [ ] Enregistrer une dépense, fermer l'app, la rouvrir : la dépense est toujours là.
- [ ] Les fichiers apparaissent dans Fichiers > Sur mon iPhone > ÉpiFrais.
- [ ] Archiver une année, exporter en ZIP vers Fichiers, supprimer l'archive, **restaurer** depuis Fichiers.
- [ ] Restaurer une ancienne sauvegarde `.json` de la version web.
- [ ] PDF et CSV : la feuille de partage s'ouvre ; le PDF contient les photos.
- [ ] Limite 500 Mo : message clair, ajout bloqué, export et suppression toujours possibles.
- [ ] Achat de l'abonnement (sandbox) : limite levée, bannière retirée. « Restaurer mes achats » sur un autre iPhone.
- [ ] Résiliation en sandbox : données intactes, ajout bloqué seulement au-delà de 500 Mo.
- [ ] Publicité : message de consentement (compte dans l'UE), fenêtre de suivi Apple, bannière visible **et non
      superposée à la barre d'onglets** (ajuster `margin`/CSS `body.has-ad` si besoin), absente quand un justificatif est affiché.
- [ ] Gros volume : 300+ photos, export ZIP puis restauration sans arrêt de l'app.
- [ ] Espace disque presque plein : message d'erreur propre, aucune donnée corrompue.
- [ ] Mode sombre, grandes tailles de texte, VoiceOver sur l'écran de saisie.

## 5. Pages légales (GitHub Pages)
Dépôt GitHub → Settings → Pages → source « Deploy from a branch », branche `main`, dossier `/docs`. Les pages seront sur
`https://megdishe.github.io/epifrais-angular/` (déjà référencé dans `src/config.ts`). Ajoutez-y une **adresse e-mail de
contact** : les pages n'indiquent aujourd'hui que le siège social.

## 6. À faire valider par un professionnel
Mentions légales de l'éditeur (directeur de la publication), médiateur de la consommation, traitement du droit de
rétractation, conformité RGPD/ePrivacy de la publicité. Ces textes sont une base technique, pas un avis juridique.

## 7. Construire
```
npm ci
npm run ios:sync   # build web + copie dans le projet iOS
npm run ios:open   # ouvre Xcode ; Product > Archive pour TestFlight
```
Node 24 ou plus est requis par la CLI Capacitor 9.

## 8. Limites connues
- Capacitor 9 n'expose plus l'espace disque libre : pour les abonnés, la limite réelle est celle de l'iPhone ; un disque
  plein produit une erreur claire (« Espace insuffisant sur l'iPhone ») sans corrompre l'index.
- Les archives ZIP > 4 Go ne sont pas prises en charge.
- Données non chiffrées par l'app (protégées par le verrouillage iOS) ; pas de synchronisation entre appareils.
- Android : à faire (même code ; ajouter la plateforme, l'ID AdMob Android et le produit Google Play).
