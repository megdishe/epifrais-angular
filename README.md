# ÉpiFrais

Application web Angular 22.3.0 pour scanner et classer des justificatifs professionnels depuis un iPhone ou un ordinateur. Les comptes sont propres à ÉpiFrais. Aucune connexion ChatGPT, Apple ou Google n’est nécessaire.

## Démarrage

Avec Docker Compose, exécuter `docker compose up --build -d` puis ouvrir http://localhost:3000. Le volume nommé conserve les comptes et les justificatifs entre redémarrages. Sans Docker, utiliser Node.js 24.15 ou supérieur et exécuter `npm ci`, `npm run build` puis `npm start`.

Pour l’accès mobile, exposer le service derrière un reverse proxy HTTPS et définir PUBLIC_ORIGIN à l’origine publique exacte. Dans Safari, ouvrir cette adresse puis Partager → Sur l’écran d’accueil. Une connexion au serveur est requise pour enregistrer et consulter les notes. Sauvegarder la base via l’API de sauvegarde SQLite ou arrêter le service avant de copier le volume entier.

## Architecture

| Composant | Implémentation |
|---|---|
| Interface | Composants Angular standalone, rendu zoneless, Signals, filtres calculés, Signal Forms, gabarits @if et @for. |
| API | Node.js et API HTTP JSON de même origine. Mot de passe dérivé avec PBKDF2, sessions opaques stockées sous forme de condensats, cookie HttpOnly. |
| Persistance | SQLite en mode WAL. Les métadonnées et les pages JPEG sont enregistrées dans la même transaction. Les requêtes sur les dépenses sont limitées au propriétaire. |
| Scan | Tesseract.js en français dans un Web Worker du navigateur. Les ressources OCR sont hébergées avec l’app. Relecture obligatoire avant validation. Jusqu’à huit images par note. |
| Export | jsPDF chargé à la demande. Les filtres sélectionnent les notes. Les montants HT, TVA facturée et TTC sont calculés en centimes. Les numéros du tableau renvoient aux justificatifs en annexe. |
| Événements | Pas de broker. Les requêtes métier sont synchrones. Stripe envoie les événements d’abonnement vers le webhook signé de l’API. |
| Publicités | Emplacement de sponsor direct, activé par SPONSOR_NAME et SPONSOR_URL (HTTPS). Les comptes payants ne reçoivent pas le sponsor. |
| Paiement | Stripe Checkout et portail client, abonnement annuel de 500 centimes EUR. L’état d’abonnement est calculé côté serveur. |

Le compte se crée avec un identifiant et un mot de passe. Le profil peut être renommé ou supprimé. La suppression efface les dépenses et les images associées. La version initiale ne comprend pas de récupération de mot de passe par e-mail.

## Monétisation

Configurer le portail client dans Stripe, définir STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET comme secrets de l’environnement puis enregistrer le webhook HTTPS `/api/stripe/webhook` pour customer.subscription.created, customer.subscription.updated et customer.subscription.deleted. Utiliser les identifiants de test pour valider création, renouvellement, expiration et annulation avant de passer au mode réel. Les clés et les données de clients ne doivent jamais être commitées dans Git. L’éditeur doit renseigner ses informations de vente et de confidentialité avant commercialisation.
