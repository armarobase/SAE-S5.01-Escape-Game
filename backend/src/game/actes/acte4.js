// Acte 4 : "Code d'autorisation", GDD §4.1
// Machine à états pure : elle ne connaît ni MQTT ni la base de données.
//
// Énigme unique, "Assemblage et saisie du code final" : les joueurs rassemblent les fragments
// livrés par les trois actes précédents (dans les logs et mails débloqués), les mettent dans le
// bon ordre et saisissent le code au joystick. La carte envoie le code complet en une seule fois
// (docs/mqtt.md §3) ; c'est ici que l'on décide s'il est bon, et l'on répond sur le LCD.
//
// Règles de jeu :
//  - le code attendu est l'assemblage des fragments des actes 1 à 3, dans l'ordre de ORDRE_FRAGMENT ;
//  - un code faux est une erreur (la jauge monte, essais illimités) et affiche "Code refuse" ;
//  - un code juste résout l'énigme : le Data-Monstre est désactivé, c'est la victoire ;
//  - à l'arrivée dans l'acte, le monstre brouille des fragments selon la jauge (jauge.js,
//    nbFragmentsBrouilles) : les joueurs doivent alors les retrouver ailleurs que dans les documents.
const config = require('../config');
const jauge = require('../jauge');

const VERROUILLEE = 'verrouillee';
const ACTIVE = 'active';
const RESOLUE = 'resolue';

// Identifiant de l'énigme, identique à celui de la base (db/catalogue.js)
const CODES = { code: 'acte4_code' };

// Effets renvoyés par l'acte (même format que les actes précédents, traduits par la session) :
//   { type: 'enigme', code, etat }                    l'énigme change d'état
//   { type: 'brouillage', actes }                     fragments brouillés par le monstre (numéros d'actes)
//   { type: 'lcd', ligne1, ligne2 }                   message à afficher sur le LCD
//   { type: 'action' }                                action utile des joueurs : la jauge baisse
//   { type: 'erreur', raison }                        code faux : la jauge monte
//   { type: 'acte_resolu', acte }                     dernier acte : pas de fragment à livrer
//   { type: 'ignore', raison }                        message ignoré, à journaliser

// Code final : les fragments des trois premiers actes, mis dans l'ordre d'assemblage.
// Lu dans config.js à chaque appel : changer un fragment ne demande de modifier qu'un seul fichier.
function codeAttendu() {
  return [config.acte1, config.acte2, config.acte3]
    .slice()
    .sort((a, b) => a.ORDRE_FRAGMENT - b.ORDRE_FRAGMENT)
    .map((acte) => acte.FRAGMENT)
    .join('');
}

// Le LCD n'affiche ni accents ni plus de 16 caractères par ligne (docs/mqtt.md §4) :
// le backend nettoie et coupe ses messages, la carte n'a rien à faire.
const LARGEUR_LCD = 16;
function pourLcd(texte) {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, LARGEUR_LCD);
}

function lcd(ligne1, ligne2 = '') {
  return { type: 'lcd', ligne1: pourLcd(ligne1), ligne2: pourLcd(ligne2) };
}

// Début de l'acte : énigme active, consigne sur le LCD, fragments brouillés selon la jauge.
// `jaugeArrivee` : valeur de la jauge à l'arrivée dans l'acte.
function demarrer(jaugeArrivee = jauge.JAUGE_DEPART) {
  const etat = {
    enigmes: { [CODES.code]: ACTIVE },
    brouilles: jauge.actesBrouilles(jaugeArrivee),
    nbEssais: 0,
    resolu: false,
  };

  const effets = [
    { type: 'enigme', code: CODES.code, etat: ACTIVE },
    { type: 'brouillage', actes: etat.brouilles },
    lcd("Code d'arret", consigneBrouillage(etat.brouilles.length)),
  ];
  return { etat, effets };
}

// Deuxième ligne de la consigne : nombre de chiffres, ou nombre de fragments brouillés
function consigneBrouillage(nbBrouilles) {
  if (nbBrouilles === 0) return `${codeAttendu().length} chiffres`;
  return `${nbBrouilles} brouille${nbBrouilles > 1 ? 's' : ''}`;
}

// Traite un message de capteur. `element` est la fin du topic : 'code'.
// Modifie `etat` et renvoie la liste des effets.
function traiterMessage(etat, element, valeur) {
  if (element !== 'code') return [ignorer(`élément inconnu : ${element}`)];
  if (typeof valeur !== 'string' || !/^\d+$/.test(valeur)) {
    return [ignorer(`code : valeur inattendue (${JSON.stringify(valeur)})`)];
  }
  if (etat.enigmes[CODES.code] !== ACTIVE) {
    return [ignorer(`code : énigme ${etat.enigmes[CODES.code]}`)];
  }

  etat.nbEssais += 1;

  if (valeur !== codeAttendu()) {
    // Un code de mauvaise longueur est refusé de la même façon : la carte ne vérifie rien.
    return [
      { type: 'erreur', raison: `code refusé (essai ${etat.nbEssais}) : ${valeur}` },
      lcd('Code refuse', 'Essayez encore'),
    ];
  }

  etat.enigmes[CODES.code] = RESOLUE;
  etat.resolu = true;
  return [
    { type: 'enigme', code: CODES.code, etat: RESOLUE },
    { type: 'action' },
    lcd('Code accepte', 'Monstre arrete'),
    // Pas de fragment : c'est le dernier acte, sa résolution donne la victoire
    { type: 'acte_resolu', acte: 4 },
  ];
}

function ignorer(raison) {
  return { type: 'ignore', raison };
}

module.exports = { CODES, VERROUILLEE, ACTIVE, RESOLUE, demarrer, traiterMessage, codeAttendu };
