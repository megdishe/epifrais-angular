// Installation de l'application en un geste. Aucune fenêtre d'explication.
//  - Chrome, Edge, Android : le navigateur propose son installation native (beforeinstallprompt).
//  - iPhone : iOS n'autorise aucune installation par script. Le bouton ouvre directement la
//    feuille de partage ; il reste à y toucher « Sur l'écran d'accueil ».
const button = document.querySelector('#install');
const hint = document.querySelector('#install-hint');
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let offered = null;

function say(text) { hint.textContent = text; hint.hidden = !text; }
if (!standalone()) button.hidden = false;

addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); offered = event; });
addEventListener('appinstalled', () => { offered = null; button.hidden = true; say(''); });

button.onclick = async () => {
  if (offered) {
    const event = offered; offered = null;
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome !== 'accepted') say('Installation annulée. Vous pouvez la relancer à tout moment.');
    return;
  }
  if (ios) {
    say('Touchez « Sur l’écran d’accueil », puis « Ajouter ».');
    if (navigator.share) {
      try { await navigator.share({ title: 'ÉpiFrais', url: location.origin + '/?carnet=1' }); }
      catch (e) { if (e.name !== 'AbortError') say('Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».'); }
    } else say('Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».');
    return;
  }
  say('Ouvrez le menu de votre navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».');
};
