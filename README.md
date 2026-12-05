# ÉpiFrais

Application web Angular 22.3.0 pour scanner et classer des justificatifs professionnels depuis un iPhone ou un ordinateur. Les comptes sont propres à ÉpiFrais. Aucune connexion ChatGPT, Apple ou Google n’est nécessaire.

## Démarrage

Avec Docker Compose, exécuter `docker compose up --build -d` puis ouvrir http://localhost:3000. Le volume nommé conserve les comptes et les justificatifs entre redémarrages. Sans Docker, utiliser Node.js 24.15 ou supérieur et exécuter `npm ci`, `npm run build` puis `npm start`.

Pour l’accès mobile, exposer le service derrière un reverse proxy HTTPS et définir PUBLIC_ORIGIN à l’origine publique exacte. Dans Safari, ouvrir cette adresse puis Partager → Sur l’écran d’accueil. Scanner, enregistrer et exporter fonctionnent sans compte et sans connexion une fois l’application chargée ; les notes restent sur l’appareil. Sur iPhone, ajouter l’application à l’écran d’accueil : dans Safari, iOS peut effacer les données d’un site après sept jours sans visite. Le volume Docker ne contient plus que les comptes : le sauvegarder via l’API de sauvegarde SQLite ou arrêter le service avant de le copier.

## Architecture

| Composant | Implémentation |
|---|---|
| Interface | Composants Angular standalone, rendu zoneless, Signals, filtres calculés, Signal Forms, gabarits @if et @for. |
| API | Node.js et API HTTP JSON de même origine. Mot de passe dérivé avec PBKDF2, sessions opaques stockées sous forme de condensats, cookie HttpOnly. |
| Persistance | Les dépenses et les photos de justificatifs sont stockées **sur l’appareil** (IndexedDB, une transaction par note), jamais sur le serveur. Le serveur ne garde que les comptes facultatifs (SQLite en mode WAL en local, D1 sur Cloudflare). Sauvegarde et restauration par fichier JSON depuis « Mon compte ». |
| Scan | Tesseract.js en français dans un Web Worker du navigateur. Les ressources OCR sont hébergées avec l’app. Relecture obligatoire avant validation. Jusqu’à huit images par note. |
| Export | jsPDF chargé à la demande. Les filtres sélectionnent les notes. Les montants HT, TVA facturée et TTC sont calculés en centimes. Les numéros du tableau renvoient aux justificatifs en annexe. |
| Événements | Pas de broker. Les requêtes métier sont synchrones. Stripe envoie les événements d’abonnement vers le webhook signé de l’API. |
| Publicités | Emplacement de sponsor direct, activé par SPONSOR_NAME et SPONSOR_URL (HTTPS). Les comptes payants ne reçoivent pas le sponsor. |
| Paiement | Stripe Checkout et portail client, abonnement annuel de 500 centimes EUR. L’état d’abonnement est calculé côté serveur. |

Le compte est facultatif : il sert à l’abonnement sans publicité. Il se crée avec un identifiant et un mot de passe. Le profil peut être renommé ou supprimé. La suppression efface le compte et les éventuelles notes encore présentes sur le serveur (anciennes versions) ; les notes de l’appareil ne sont pas concernées. La version initiale ne comprend pas de récupération de mot de passe par e-mail.

## Monétisation

Configurer le portail client dans Stripe, définir STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET comme secrets de l’environnement puis enregistrer le webhook HTTPS `/api/stripe/webhook` pour customer.subscription.created, customer.subscription.updated et customer.subscription.deleted. Utiliser les identifiants de test pour valider création, renouvellement, expiration et annulation avant de passer au mode réel. Les clés et les données de clients ne doivent jamais être commitées dans Git. L’éditeur doit renseigner ses informations de vente et de confidentialité avant commercialisation.

## Héberger gratuitement sur un sous-domaine Cloudflare

L’offre à utiliser est **Workers Free** avec **D1 Free**. Le sous-domaine HTTPS workers.dev est inclus. L’application Angular, les fichiers OCR et les photos de justificatifs restent sous le contrôle du titulaire du compte. Les fichiers publics sont servis par Workers Static Assets. La base D1 gratuite est limitée à 500 Mo par base et peut se remplir rapidement avec les photos. Le stockage de compte total est limité à 5 Go et le Worker à 100 000 requêtes dynamiques par jour. Ces plafonds et l’offre peuvent évoluer.

1. Créer ou ouvrir un compte Cloudflare sur le plan gratuit. Depuis Workers & Pages, choisir le sous-domaine workers.dev du compte.
2. Sur un Mac avec Node 24.15 ou supérieur, cloner le dépôt GitHub et exécuter les commandes suivantes à sa racine.

```sh
npm ci
npx --yes wrangler@4.170.0 login
npm run deploy:free
```

Le script retrouve la base D1 nommée **epifrais**, la crée au premier déploiement, applique les migrations, puis publie l’API et les ressources statiques. Wrangler affiche l’URL effective. Réutiliser la commande deploy:free pour les versions suivantes. Les documents déjà stockés sur un autre hébergement nécessitent une migration distincte. Un domaine acheté comme un .fr peut être rattaché ultérieurement.

## Activer les revenus publicitaires

L’entrée publique contient un guide et un emplacement responsive manuel. Les utilisateurs gratuits peuvent ouvrir ce guide depuis le carnet. Le sponsor direct reste disponible dans le tableau de bord. Le serveur vérifie la session avant chaque chargement de l’emplacement AdSense. Un abonnement actif exclut les annonces quand le visiteur est connecté. Les écrans contenant des reçus ne chargent aucun script AdSense.

1. Dans AdSense, ajouter le site public sous le nom de domaine accepté par Google. Créer un bloc display responsive. Dans les paramètres du Worker Cloudflare, définir **ADSENSE_CLIENT** (identifiant ca-pub- à 16 chiffres). Le site publie alors la ligne de vérification à **/ads.txt**. Choisir la vérification par ads.txt dans AdSense.
2. Publier les mentions de l’éditeur et la politique de confidentialité correspondant aux traitements réels. Dans AdSense, publier le message **Réglementations européennes** de la CMP Google pour ce site, avec possibilité de refuser ou modifier son choix. Désactiver les annonces automatiques pour ce domaine afin d’utiliser uniquement le bloc manuel. Vérifier tout autre message exigé selon les pays servis.
3. Après acceptation du site et activation des annonces dans AdSense, définir **ADSENSE_SLOT** (identifiant numérique du bloc à 10 chiffres) et **ADSENSE_READY=yes** sur le Worker. Appliquer les changements. Sur Docker, ces trois valeurs se configurent via l’environnement Compose.
4. Vérifier le formulaire de consentement et sa révocation, puis les rapports d’impressions dans AdSense. L’affichage dépend de la disponibilité de l’inventaire et du consentement. Une ouverture de page peut produire zéro impression rémunérée. Les revenus et les versements se consultent chez Google.

Le guide public sert de page d’entrée. L’adresse **/?carnet=1** ouvre directement l’application. Les variables de publicité sont facultatives. En leur absence, le guide et l’application restent utilisables. La commande de déploiement conserve les variables du Worker. Aucune clé Stripe ni donnée client ne doit être publiée sur GitHub.


## GitHub Actions

Chaque push sur main teste, compile et déploie le Worker epifrais-dev et la base D1 epifrais-dev. Dans Settings → Secrets and variables → Actions, ajouter CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN. Limiter le jeton au compte Cloudflare concerné avec Workers Scripts:Edit et D1:Edit. Le workflow dev peut également être relancé depuis Actions après la configuration des secrets.

Pour publier une version, ouvrir Actions → Nouvelle release → Run workflow, choisir main et saisir une version libre, par exemple 1.0.1. Après les tests et la compilation, GitHub publie le tag v1.0.1, les notes et le paquet du Worker. La mise en production sur epifrais reste une opération distincte.

## Connexion Google et Apple

Créer un client OAuth Google de type application web et, pour Apple, un Services ID associé à un App ID avec Sign in with Apple. Enregistrer les URI de retour exactes de chaque environnement :

- Google : `https://epifrais.epiccraft.workers.dev/api/auth/google/callback`
- Apple : `https://epifrais.epiccraft.workers.dev/api/auth/apple/callback`

Remplacer le domaine pour dev. Dans les paramètres du Worker, renseigner GOOGLE_CLIENT_ID et APPLE_CLIENT_ID (le Services ID). Stocker GOOGLE_CLIENT_SECRET et APPLE_CLIENT_SECRET dans les secrets Cloudflare. Le secret Apple est le JWT client signé pour le Services ID et doit être renouvelé avant expiration. Chaque fournisseur configuré apparaît sur le formulaire de connexion. Il dispose de son propre carnet, sans rapprochement par e-mail.

La vidéo de 12 secondes est hébergée avec le site. Les services de publicité nécessitent un choix préalable sur l’accueil et la CMP conserve son rôle. Avant commercialisation, valider le contact de l’éditeur, les durées des sauvegardes et les garanties de transfert des prestataires dans la notice de confidentialité.

## Stockage sur l’appareil et migration

Les notes enregistrées avant ce changement sont encore dans les tables `expenses` et `receipts` du serveur. À l’ouverture, un utilisateur connecté qui en possède voit un bouton « Rapatrier sur cet appareil » : l’application copie les notes localement, vérifie la copie, puis appelle `DELETE /api/expenses`. `PUT /api/expenses/:id` répond désormais 410. Lorsque les anciens comptes ont migré, ces deux tables et les routes GET correspondantes pourront être supprimées par une migration.
