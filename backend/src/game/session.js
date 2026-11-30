// Déroulement d'une partie, en mémoire (GDD §2) : acte en cours, temps restant, jauge,
// fragments collectés, victoire et défaite.
// Comme les actes, la session est pure : ni MQTT, ni base de données, ni vrai timer.
// Chaque fonction renvoie une liste d'effets, que la couche de liaison (index.js)
// transforme en messages MQTT et en écritures en base. Le temps avance quand on appelle tick().
const config = require('./config');
const jauge = require('./jauge');
const acte1 = require('./actes/acte1');
const acte2 = require('./actes/acte2');
const acte3 = require('./actes/acte3');
const acte4 = require('./actes/acte4');

// Actes disponibles.
// Le dernier acte jouable est réglé dans config.js (DERNIER_ACTE).
// Un acte fournit demarrer() et traiterMessage(), et facultativement tick(etat) s'il dépend du temps.
const ACTES = { 1: acte1, 2: acte2, 3: acte3, 4: acte4 };

// Effets renvoyés par la session :
//   { type: 'etat_jeu', statut, acte }        statut ou acte courant modifié (topic datamonstre/jeu/etat)
//   { type: 'jauge', valeur, cause }          nouvelle valeur exacte de la jauge ; cause : 'depart',
//                                             'inactivite' (chaque seconde), 'pollution' (notifications
//                                             en attente, Acte 1), 'action' (joueurs) ou 'erreur'
//   { type: 'notifications', acte, file, triees, total }   file de notifications de l'Acte 1 (écran)
//   { type: 'lcd', acte, ligne1, ligne2 }     message du LCD de l'Acte 4 (texte sans accents, 16 caractères max)
//   { type: 'brouillage', acte, actes }       Acte 4 : fragments brouillés par le monstre (numéros d'actes)
//   { type: 'eclat', acte, numero }           bref éclat d'une LED (retour au joueur après un appui)
//   { type: 'erreur', acte, raison }          erreur des joueurs (jauge en hausse), à compter et journaliser
//   { type: 'led', acte, numero, valeur }     LED d'un poste à allumer ou éteindre
//   { type: 'enigme', acte, code, etat }      une énigme change d'état
//   { type: 'fragment', acte, valeur, ordre } fragment du code final collecté
//   { type: 'fin', statut, raison }           fin de partie : 'victoire' ou 'defaite'
//   { type: 'ignore', raison }                message ignoré, à journaliser

// Nouvelle partie : Acte 1 actif, jauge de départ, durée complète
function demarrerPartie() {
  const partie = {
    statut: 'en_cours',
    acteCourant: 1,
    jauge: jauge.JAUGE_DEPART,
    tempsRestantS: config.DUREE_PARTIE_S,
    secondesSansAction: 0,
    fragments: [],
    etatActe: null, // état interne de l'acte en cours (fourni par le module de l'acte)
  };

  const effets = [
    { type: 'etat_jeu', statut: partie.statut, acte: partie.acteCourant },
    { type: 'jauge', valeur: partie.jauge, cause: 'depart' },
  ];
  entrerDansActe(partie, 1, effets);
  return { partie, effets };
}

// Une seconde de jeu : appelée chaque seconde par le timer (ou directement par les tests)
function tick(partie) {
  const effets = [];
  if (partie.statut !== 'en_cours') return effets;

  partie.tempsRestantS -= 1;
  partie.secondesSansAction += 1;

  // Un acte peut réduire la montée par inactivité (FACTEUR_INACTIVITE dans config.js, 1 par défaut)
  const reglagesActe = config[`acte${partie.acteCourant}`] || {};
  const facteur = reglagesActe.FACTEUR_INACTIVITE ?? 1;
  const avant = partie.jauge;
  partie.jauge = jauge.appliquerSeconde(partie.jauge, partie.secondesSansAction, facteur);
  if (partie.jauge !== avant) {
    effets.push({ type: 'jauge', valeur: partie.jauge, cause: 'inactivite' });
  }

  // Défaite si la jauge atteint son maximum ou si le temps est écoulé (GDD §2.3)
  if (jauge.estPleine(partie.jauge)) {
    terminer(partie, 'defaite', 'jauge pleine', effets);
  } else if (partie.tempsRestantS <= 0) {
    terminer(partie, 'defaite', 'temps écoulé', effets);
  }

  // Les actes qui dépendent du temps (ex. délai d'absence de l'Acte 2) avancent aussi d'une seconde,
  // sauf si la partie vient de se terminer
  const moduleActe = ACTES[partie.acteCourant];
  if (partie.statut === 'en_cours' && moduleActe && moduleActe.tick) {
    appliquerEffetsActe(partie, partie.acteCourant, moduleActe.tick(partie.etatActe), effets);
  }
  return effets;
}

// Message d'un capteur, par exemple topic 'datamonstre/acte1/bouton/2' et valeur 'appui'.
// Il est transmis à l'acte en cours, puis ses effets sont appliqués.
function traiterMessage(partie, topic, valeur) {
  const effets = [];

  if (partie.statut !== 'en_cours') {
    effets.push({ type: 'ignore', raison: `partie terminée (${partie.statut}) : ${topic}` });
    return effets;
  }

  // Topic d'un capteur : datamonstre/acte<numéro>/<élément>
  const correspondance = /^datamonstre\/acte(\d)\/(.+)$/.exec(topic);
  if (!correspondance) {
    effets.push({ type: 'ignore', raison: `topic inattendu : ${topic}` });
    return effets;
  }
  const numero = Number(correspondance[1]);
  const element = correspondance[2];

  if (numero !== partie.acteCourant) {
    effets.push({ type: 'ignore', raison: `acte ${numero} alors que l'acte en cours est ${partie.acteCourant} : ${topic}` });
    return effets;
  }
  const moduleActe = ACTES[numero];
  if (!moduleActe) {
    effets.push({ type: 'ignore', raison: `acte ${numero} pas encore implémenté : ${topic}` });
    return effets;
  }

  const effetsActe = moduleActe.traiterMessage(partie.etatActe, element, valeur);
  appliquerEffetsActe(partie, numero, effetsActe, effets);
  return effets;
}

// Traduit les effets d'un acte en effets de session
function appliquerEffetsActe(partie, numero, effetsActe, effets) {
  for (const effet of effetsActe) {
    if (effet.type === 'action') {
      // Action utile : la jauge baisse et le compteur d'inactivité repart de zéro
      partie.jauge = jauge.appliquerAction(partie.jauge);
      partie.secondesSansAction = 0;
      effets.push({ type: 'jauge', valeur: partie.jauge, cause: 'action' });
    } else if (effet.type === 'erreur') {
      // Erreur : la jauge monte, mais le compteur d'inactivité continue (ce n'est pas une action utile)
      partie.jauge = jauge.appliquerErreur(partie.jauge);
      effets.push({ type: 'jauge', valeur: partie.jauge, cause: 'erreur' });
      effets.push({ type: 'erreur', acte: numero, raison: effet.raison });
    } else if (effet.type === 'pollution') {
      // Notifications en attente : le monstre grossit, sans compter comme une erreur des joueurs
      partie.jauge = jauge.borner(partie.jauge + effet.points);
      effets.push({ type: 'jauge', valeur: partie.jauge, cause: 'pollution' });
    } else if (effet.type === 'acte_resolu') {
      if (effet.fragment !== undefined) {
        const fragment = { acte: numero, valeur: effet.fragment, ordre: effet.ordre };
        partie.fragments.push(fragment);
        effets.push({ type: 'fragment', ...fragment });
      }
      passerActeSuivant(partie, effets);
    } else if (effet.type === 'ignore') {
      effets.push(effet);
    } else {
      // led, eclat, enigme, notifications : on précise de quel acte vient l'effet
      effets.push({ ...effet, acte: numero });
    }
  }
}

function passerActeSuivant(partie, effets) {
  // La résolution du dernier acte jouable donne la victoire
  // (Acte 4 : code final saisi)
  if (partie.acteCourant >= config.DERNIER_ACTE) {
    terminer(partie, 'victoire', `acte ${partie.acteCourant} résolu (dernier acte)`, effets);
    return;
  }
  entrerDansActe(partie, partie.acteCourant + 1, effets);
  effets.push({ type: 'etat_jeu', statut: partie.statut, acte: partie.acteCourant });
}

function entrerDansActe(partie, numero, effets) {
  partie.acteCourant = numero;
  partie.etatActe = null;
  const moduleActe = ACTES[numero];
  if (!moduleActe) return; // acte pas encore implémenté : ses messages seront ignorés

  // La jauge à l'arrivée sert à l'Acte 4 (fragments brouillés) ; les autres actes l'ignorent
  const debut = moduleActe.demarrer(partie.jauge);
  partie.etatActe = debut.etat;
  appliquerEffetsActe(partie, numero, debut.effets, effets);
}

function terminer(partie, statut, raison, effets) {
  partie.statut = statut;
  effets.push({ type: 'fin', statut, raison });
  effets.push({ type: 'etat_jeu', statut, acte: partie.acteCourant });
}

module.exports = { demarrerPartie, tick, traiterMessage };
