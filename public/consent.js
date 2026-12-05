// Bandeau de consentement. La publicité (Google AdSense) n'est chargée qu'après un « oui »
// explicite ; refuser est aussi simple qu'accepter ; le choix se modifie à tout moment.
// Aucun script ni cookie non essentiel n'est chargé avant le choix.
import { KEY, parse, serialize, expiryCookies } from "/consent-core.js";

const read = () => { try { return parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (ads) => { try { localStorage.setItem(KEY, serialize(ads)); } catch { /* stockage refusé : le choix ne sera pas mémorisé */ } };
const h = (tag, attrs = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), attrs);
  el.append(...kids);
  return el;
};

let adsLoaded = false;
function loadAds() {
  if (adsLoaded || !document.getElementById("ad")) return;
  adsLoaded = true;
  document.head.append(h("script", { src: "/guide-ads.js" }));
}

function applyChoice(ads) {
  const before = read();
  write(ads);
  if (ads) loadAds();
  else if (adsLoaded || before?.ads) {
    // Retrait : on ne peut pas décharger un script déjà exécuté ni effacer les cookies de Google
    // sur ses propres domaines ; on supprime les nôtres et on recharge la page sans le script.
    for (const c of expiryCookies(location.hostname)) document.cookie = c;
    location.reload();
  }
}

function banner(onDone, openSettings) {
  const bar = h("section", { className: "consent", role: "region" });
  bar.setAttribute("aria-label", "Cookies et publicité");
  const refuse = h("button", { type: "button", className: "consent-btn" }, "Tout refuser");
  const settings = h("button", { type: "button", className: "consent-btn" }, "Personnaliser");
  const accept = h("button", { type: "button", className: "consent-btn" }, "Tout accepter");
  refuse.onclick = () => { bar.remove(); onDone(false); };
  accept.onclick = () => { bar.remove(); onDone(true); };
  settings.onclick = () => { bar.remove(); openSettings(); };
  bar.append(
    h("h2", {}, "Cookies et publicité"),
    h("p", {}, "ÉpiFrais n’utilise que des cookies nécessaires à la connexion. Avec votre accord, Google peut afficher des annonces sur cette page et utiliser des cookies pour cela. Votre carnet et vos justificatifs n’en chargent jamais. Refuser ne limite aucune fonction."),
    h("div", { className: "consent-actions" }, refuse, settings, accept),
    h("a", { href: "/confidentialite.html#cookies-et-publicite" }, "En savoir plus"),
  );
  document.body.append(bar);
  refuse.focus({ preventScroll: true });
}

function settingsDialog(current) {
  const dialog = h("dialog", { className: "consent-dialog" });
  dialog.setAttribute("aria-labelledby", "consent-title");
  const ads = h("input", { type: "checkbox", id: "consent-ads", checked: current?.ads === true });
  const save = h("button", { type: "button", className: "consent-btn" }, "Enregistrer mon choix");
  const close = h("button", { type: "button", className: "consent-btn" }, "Fermer");
  const necessary = h("input", { type: "checkbox", checked: true, disabled: true, id: "consent-necessary" });
  dialog.append(
    h("h2", { id: "consent-title" }, "Vos choix"),
    h("div", { className: "consent-row" }, necessary, h("label", { htmlFor: "consent-necessary" }, h("strong", {}, "Nécessaires"), " — connexion et mémorisation de ce choix. Toujours actifs.")),
    h("div", { className: "consent-row" }, ads, h("label", { htmlFor: "consent-ads" }, h("strong", {}, "Publicité"), " — annonces Google AdSense sur la page d’accueil. Désactivé tant que vous ne l’autorisez pas.")),
    h("p", {}, "Si vous autorisez la publicité, Google peut vous présenter son propre message de consentement. Vous pouvez changer d’avis à tout moment depuis « Gérer les cookies » en bas de page."),
    h("div", { className: "consent-actions" }, close, save),
  );
  close.onclick = () => dialog.close();
  save.onclick = () => { dialog.close(); applyChoice(ads.checked); };
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

async function main() {
  let placement = null;
  try {
    const r = await fetch("/api/public-ad", { cache: "no-store" });
    placement = r.ok ? (await r.json()).placement : null;
  } catch { /* hors ligne */ }
  // Sans publicité configurée, aucun cookie non essentiel n'existe : ni bandeau, ni gestion.
  if (!placement) return;
  const manage = document.getElementById("cookies");
  if (manage) { manage.hidden = false; manage.onclick = () => settingsDialog(read()); }
  const choice = read();
  if (choice?.ads) loadAds();
  else if (!choice && document.getElementById("ad")) banner(applyChoice, () => settingsDialog(null));
}
main();
