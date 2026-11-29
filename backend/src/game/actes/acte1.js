// Acte 1 : "Alerte surcharge" (tutoriel), GDD §4.1
// Machine à états pure : elle ne connaît ni MQTT ni la base de données.
// Elle reçoit un message de capteur (ou une seconde qui passe) et renvoie la liste des effets
// à appliquer (LED, énigme résolue, jauge...). C'est la session qui les applique.
//
// Chaque énigme suit : verrouillee -> active -> resolue.
// Le badge ouvre la console et débloque les trois autres énigmes, résolues ensuite dans un ordre libre.
//
// Énigme "Notifications push" : des notifications arrivent à l'écran, une toutes les
// INTERVALLE_NOTIFICATION_S secondes, et s'empilent dans une file. Les joueurs trient celle
// en tête de file avec deux boutons du poste : "garder" (utile) ou "supprimer" (inutile).
// Un bon tri calme le monstre, un mauvais tri est une erreur. Plus la file est longue, plus le
// monstre grossit. L'énigme est résolue quand toutes les notifications ont été triées.
const config = require('../config');

const {
  NB_BOUTONS, BADGES_AUTORISES, SEUIL_SLIDER, SEUIL_LUMIERE, FRAGMENT, ORDRE_FRAGMENT,
  BOUTON_GARDER, BOUTON_SUPPRIMER, INTERVALLE_NOTIFICATION_S, NOTIFICATIONS_AU_DEPART,
  POIDS_NOTIFICATION_EN_ATTENTE, NOTIFICATIONS,
} = config.acte1;

const VERROUILLEE = 'verrouillee';
const ACTIVE = 'active';
const RESOLUE = 'resolue';

// Identifiants des énigmes, identiques à ceux de la base (db/catalogue.js)
const CODES = {
  badge: 'acte1_badge',
  notifications: 'acte1_notifications',
  ecran: 'acte1_ecran',
  veille: 'acte1_veille',
};

// Bouton sans rôle dans le tri : sa LED sert de témoin ("des notifications attendent")
const LED_TEMOIN = [1, 2, 3].find((n) => n <= NB_BOUTONS && n !== BOUTON_GARDER && n !== BOUTON_SUPPRIMER);

// Effets renvoyés par l'acte (la session les traduit en MQTT, base de données, jauge, écran) :
//   { type: 'enigme', code, etat }        une énigme change d'état
//   { type: 'led', numero, valeur }       LED d'un bouton : 'on' ou 'off'
//   { type: 'eclat', numero }             bref éclat de la LED du bouton pressé (retour au joueur)
//   { type: 'notifications', file, triees, total }   la file de notifications a changé (écran)
//   { type: 'action' }                    action utile des joueurs : la jauge baisse
//   { type: 'erreur', raison }            erreur des joueurs : la jauge monte
//   { type: 'pollution', points }         les notifications en attente font grossir le monstre
//   { type: 'acte_resolu', acte, fragment, ordre }   l'acte est terminé et livre son fragment
//   { type: 'ignore', raison }            message ignoré, à journaliser

// Début de l'acte : seul le badge est actif. Les LED sont éteintes : rien à trier avant le badge.
function demarrer() {
  const etat = {
    enigmes: {
      [CODES.badge]: ACTIVE,
      [CODES.notifications]: VERROUILLEE,
      [CODES.ecran]: VERROUILLEE,
      [CODES.veille]: VERROUILLEE,
    },
    // Tri des notifications : file d'attente (identifiants), prochaine à envoyer, nombre triées
    tri: { file: [], prochaine: 0, triees: 0, secondes: 0, temoinAllume: false },
    // Dernière valeur reçue, mémorisée même quand l'énigme est verrouillée :
    // si le joueur a baissé le slider avant de badger, la carte n'enverra plus rien.
    derniereValeur: { slider: null, lumiere: null },
    resolu: false,
  };

  const effets = [];
  for (let numero = 1; numero <= NB_BOUTONS; numero++) {
    effets.push({ type: 'led', numero, valeur: 'off' });
  }
  return { etat, effets };
}

// Traite un message de capteur. `element` est la fin du topic : 'badge', 'bouton/2', 'slider', 'lumiere'.
// Modifie `etat` et renvoie la liste des effets.
function traiterMessage(etat, element, valeur) {
  const effets = [];

  if (element === 'badge') {
    traiterBadge(etat, valeur, effets);
  } else if (element.startsWith('bouton/')) {
    traiterBouton(etat, Number(element.slice('bouton/'.length)), valeur, effets);
  } else if (element === 'slider') {
    traiterCapteurASeuil(etat, 'slider', CODES.ecran, SEUIL_SLIDER, valeur, effets);
  } else if (element === 'lumiere') {
    traiterCapteurASeuil(etat, 'lumiere', CODES.veille, SEUIL_LUMIERE, valeur, effets);
  } else {
    ignorer(effets, `élément inconnu : ${element}`);
  }

  verifierFinActe(etat, effets);
  return effets;
}

// Une seconde de jeu (appelée par la session) : arrivée des notifications et pression sur le monstre
function tick(etat) {
  const effets = [];
  if (etat.enigmes[CODES.notifications] !== ACTIVE) return effets;

  const tri = etat.tri;
  tri.secondes += 1;
  if (tri.secondes % INTERVALLE_NOTIFICATION_S !== 0) return effets;

  // Chaque notification en attente fait grossir le monstre
  if (tri.file.length > 0) {
    effets.push({ type: 'pollution', points: POIDS_NOTIFICATION_EN_ATTENTE * tri.file.length });
  }
  // Puis une nouvelle notification arrive, s'il en reste
  if (envoyerNotification(tri)) signalerFile(etat, effets);
  return effets;
}

// Ouverture de la console : un badge autorisé débloque les trois autres énigmes
function traiterBadge(etat, valeur, effets) {
  if (etat.enigmes[CODES.badge] !== ACTIVE) {
    return ignorer(effets, `badge : énigme ${etat.enigmes[CODES.badge]}`);
  }
  if (!BADGES_AUTORISES.includes(valeur)) {
    // Pas de pénalité : c'est le tutoriel
    return ignorer(effets, `badge non autorisé : ${valeur}`);
  }

  changerEtat(etat, CODES.badge, RESOLUE, effets);
  effets.push({ type: 'action' });

  changerEtat(etat, CODES.notifications, ACTIVE, effets);
  changerEtat(etat, CODES.ecran, ACTIVE, effets);
  changerEtat(etat, CODES.veille, ACTIVE, effets);

  // Le tri commence : les boutons "garder" et "supprimer" s'allument, les premières notifications arrivent
  effets.push({ type: 'led', numero: BOUTON_GARDER, valeur: 'on' });
  effets.push({ type: 'led', numero: BOUTON_SUPPRIMER, valeur: 'on' });
  for (let i = 0; i < NOTIFICATIONS_AU_DEPART; i++) envoyerNotification(etat.tri);
  signalerFile(etat, effets);

  // Le slider ou le capteur de lumière était peut-être déjà sous le seuil avant le badge
  verifierSeuil(etat, 'slider', CODES.ecran, SEUIL_SLIDER, effets);
  verifierSeuil(etat, 'lumiere', CODES.veille, SEUIL_LUMIERE, effets);
}

// Notifications push : un appui trie la notification en tête de file
function traiterBouton(etat, numero, valeur, effets) {
  if (!Number.isInteger(numero) || numero < 1 || numero > NB_BOUTONS) {
    return ignorer(effets, `bouton inconnu : ${numero}`);
  }
  if (valeur !== 'appui') {
    return ignorer(effets, `bouton ${numero} : valeur inattendue (${valeur})`);
  }
  if (etat.enigmes[CODES.notifications] !== ACTIVE) {
    return ignorer(effets, `bouton ${numero} : énigme ${etat.enigmes[CODES.notifications]}`);
  }
  if (numero !== BOUTON_GARDER && numero !== BOUTON_SUPPRIMER) {
    return ignorer(effets, `bouton ${numero} : pas de rôle dans le tri`);
  }

  const tri = etat.tri;
  if (tri.file.length === 0) {
    return ignorer(effets, `bouton ${numero} : aucune notification à trier`);
  }

  const id = tri.file.shift();
  const utile = NOTIFICATIONS.find((n) => n.id === id).utile;
  const garder = numero === BOUTON_GARDER;
  tri.triees += 1;

  effets.push({ type: 'eclat', numero });
  if (garder === utile) {
    effets.push({ type: 'action' });
  } else {
    const erreur = garder ? 'gardée alors qu\'elle est inutile' : 'supprimée alors qu\'elle est utile';
    effets.push({ type: 'erreur', raison: `notification ${id} ${erreur}` });
  }

  // Toutes les notifications sont triées : l'énigme est résolue et le poste s'éteint
  if (tri.triees === NOTIFICATIONS.length) {
    changerEtat(etat, CODES.notifications, RESOLUE, effets);
    signalerFile(etat, effets);
    for (let n = 1; n <= NB_BOUTONS; n++) effets.push({ type: 'led', numero: n, valeur: 'off' });
    return undefined;
  }

  // Une fois la file vide, la suivante arrive tout de suite : les joueurs n'attendent jamais
  if (tri.file.length === 0) envoyerNotification(tri);
  signalerFile(etat, effets);
  return undefined;
}

// Ajoute la prochaine notification à la file. Renvoie false s'il n'en reste plus à envoyer.
function envoyerNotification(tri) {
  if (tri.prochaine >= NOTIFICATIONS.length) return false;
  tri.file.push(NOTIFICATIONS[tri.prochaine].id);
  tri.prochaine += 1;
  return true;
}

// Prévient l'écran du nouvel état de la file, et allume la LED témoin tant que des notifications attendent
function signalerFile(etat, effets) {
  const tri = etat.tri;
  effets.push({ type: 'notifications', file: [...tri.file], triees: tri.triees, total: NOTIFICATIONS.length });

  const allumer = tri.file.length > 0;
  if (LED_TEMOIN && allumer !== tri.temoinAllume) {
    tri.temoinAllume = allumer;
    effets.push({ type: 'led', numero: LED_TEMOIN, valeur: allumer ? 'on' : 'off' });
  }
}

// Réglage de l'écran (slider) et mise en veille (capteur de lumière) :
// l'énigme est résolue quand la valeur passe sous le seuil
function traiterCapteurASeuil(etat, capteur, code, seuil, valeur, effets) {
  if (!Number.isInteger(valeur) || valeur < 0 || valeur > 100) {
    return ignorer(effets, `${capteur} : valeur hors limites (${valeur})`);
  }
  etat.derniereValeur[capteur] = valeur;

  if (etat.enigmes[code] !== ACTIVE) {
    return ignorer(effets, `${capteur} : énigme ${etat.enigmes[code]}`);
  }
  verifierSeuil(etat, capteur, code, seuil, effets);
  return undefined;
}

function verifierSeuil(etat, capteur, code, seuil, effets) {
  const valeur = etat.derniereValeur[capteur];
  if (valeur !== null && valeur < seuil) {
    changerEtat(etat, code, RESOLUE, effets);
    effets.push({ type: 'action' });
  }
}

// L'acte est terminé quand ses 4 énigmes sont résolues : il livre son fragment (une seule fois)
function verifierFinActe(etat, effets) {
  if (etat.resolu) return;
  if (Object.values(etat.enigmes).every((e) => e === RESOLUE)) {
    etat.resolu = true;
    effets.push({ type: 'acte_resolu', acte: 1, fragment: FRAGMENT, ordre: ORDRE_FRAGMENT });
  }
}

function changerEtat(etat, code, nouvelEtat, effets) {
  etat.enigmes[code] = nouvelEtat;
  effets.push({ type: 'enigme', code, etat: nouvelEtat });
}

function ignorer(effets, raison) {
  effets.push({ type: 'ignore', raison });
}

module.exports = { CODES, VERROUILLEE, ACTIVE, RESOLUE, LED_TEMOIN, demarrer, traiterMessage, tick };
