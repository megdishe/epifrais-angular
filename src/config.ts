// Réglages à vérifier AVANT toute publication (voir docs/PUBLICATION.md).
// Les identifiants publicitaires ci-dessous sont les identifiants DE TEST publics de Google :
// ils affichent des pubs factices et ne rapportent rien. `npm run release:check` échoue tant
// qu'ils ne sont pas remplacés.
export const CONFIG = {
  /** Identifiant du produit d'abonnement créé dans App Store Connect (abonnement annuel). */
  subscriptionId: "fr.epicraft.epifrais.annuel",
  ads: {
    testing: true,
    /** Identifiant d'unité publicitaire « bannière » AdMob (iOS). */
    banner: "ca-app-pub-3940256099942544/2934735716",
  },
  /** Pages hébergées (GitHub Pages ou site de l'éditeur). */
  legal: {
    privacy: "https://megdishe.github.io/epifrais-angular/confidentialite.html",
    terms: "https://megdishe.github.io/epifrais-angular/conditions.html",
  },
} as const;
