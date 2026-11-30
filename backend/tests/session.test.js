const test = require('node:test');
const assert = require('node:assert/strict');
const session = require('../src/game/session');
const config = require('../src/game/config');

const BADGE = config.acte1.BADGES_AUTORISES[0];
const { DEPART, BAISSE_PAR_ACTION, DELAI_INACTIVITE_S, MONTEE_INACTIVITE_PAR_S } = config.jauge;
const { DELAI_ABSENCE_S } = config.acte2;
const { DELAI_CONFIRMATION_S, PORTS_ACTIFS } = config.acte3;
const PORTS_INUTILES = Array.from({ length: config.acte3.NB_PORTS }, (_, i) => i + 1).filter((n) => !PORTS_ACTIFS.includes(n));

const deType = (effets, type) => effets.filter((e) => e.type === type);

// Envoie une suite de messages [topic, valeur] et renvoie tous les effets produits
function envoyer(partie, messages) {
  return messages.flatMap(([topic, valeur]) => session.traiterMessage(partie, topic, valeur));
}

// Scénario complet de l'Acte 1 (le même que le simulateur) : badge, tri correct de toutes les
// notifications dans leur ordre d'arrivée, slider baissé, capteur de lumière couvert
const { BOUTON_GARDER, BOUTON_SUPPRIMER, NOTIFICATIONS, FACTEUR_INACTIVITE } = config.acte1;
const SCENARIO_ACTE1 = [
  ['datamonstre/acte1/badge', BADGE],
  ...NOTIFICATIONS.map((n) => [`datamonstre/acte1/bouton/${n.utile ? BOUTON_GARDER : BOUTON_SUPPRIMER}`, 'appui']),
  ['datamonstre/acte1/slider', 0],
  ['datamonstre/acte1/lumiere', 5],
];

test('une nouvelle partie démarre sur l\'Acte 1, jauge de départ, durée de la partie', () => {
  const { partie, effets } = session.demarrerPartie();
  assert.equal(partie.statut, 'en_cours');
  assert.equal(partie.acteCourant, 1);
  assert.equal(partie.jauge, DEPART);
  assert.equal(partie.tempsRestantS, config.DUREE_PARTIE_S);

  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'en_cours', acte: 1 }]);
  assert.deepEqual(deType(effets, 'jauge'), [{ type: 'jauge', valeur: DEPART, cause: 'depart' }]);
  // Les 3 LED de l'Acte 1 sont éteintes au départ : rien à trier avant le badge
  assert.equal(deType(effets, 'led').length, 3);
  assert.ok(deType(effets, 'led').every((e) => e.acte === 1 && e.valeur === 'off'));
});

test('chaque tick décompte le temps ; la jauge ne monte qu\'après le délai d\'inactivité', () => {
  const { partie } = session.demarrerPartie();
  for (let s = 0; s < DELAI_INACTIVITE_S; s++) {
    assert.deepEqual(session.tick(partie), []);
  }
  assert.equal(partie.tempsRestantS, config.DUREE_PARTIE_S - DELAI_INACTIVITE_S);
  assert.equal(partie.jauge, DEPART);

  // Pendant l'Acte 1, la montée est réduite (FACTEUR_INACTIVITE)
  const effets = session.tick(partie);
  assert.deepEqual(effets, [
    { type: 'jauge', valeur: DEPART + MONTEE_INACTIVITE_PAR_S * FACTEUR_INACTIVITE, cause: 'inactivite' },
  ]);
});

test('une action fait baisser la jauge et remet l\'inactivité à zéro', () => {
  const { partie } = session.demarrerPartie();
  for (let s = 0; s < 20; s++) session.tick(partie);
  assert.equal(partie.secondesSansAction, 20);
  const jaugeAvant = partie.jauge;

  const effets = session.traiterMessage(partie, 'datamonstre/acte1/badge', BADGE);
  assert.equal(partie.jauge, jaugeAvant - BAISSE_PAR_ACTION);
  assert.equal(partie.secondesSansAction, 0);
  assert.deepEqual(deType(effets, 'jauge'), [{ type: 'jauge', valeur: partie.jauge, cause: 'action' }]);
});

test('les effets de l\'acte sont transmis en précisant l\'acte', () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, [['datamonstre/acte1/badge', BADGE]]);
  const effets = session.traiterMessage(partie, `datamonstre/acte1/bouton/${BOUTON_SUPPRIMER}`, 'appui');
  assert.deepEqual(deType(effets, 'eclat'), [{ type: 'eclat', acte: 1, numero: BOUTON_SUPPRIMER }]);
  assert.equal(deType(effets, 'notifications')[0].acte, 1);
});

test('Acte 1 : les notifications en attente font grossir le monstre, sans compter comme une erreur', () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, [['datamonstre/acte1/badge', BADGE]]);
  const avant = partie.jauge;
  let effets = [];
  for (let s = 0; s < config.acte1.INTERVALLE_NOTIFICATION_S; s++) effets = effets.concat(session.tick(partie));
  const pollution = deType(effets, 'jauge').filter((e) => e.cause === 'pollution');
  assert.equal(pollution.length, 1);
  assert.ok(partie.jauge > avant);
  assert.deepEqual(deType(effets, 'erreur'), []);
});

test('Acte 1 : un mauvais tri est une erreur (jauge en hausse, erreur comptée)', () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, [['datamonstre/acte1/badge', BADGE]]);
  const avant = partie.jauge;
  // La première notification est inutile : la garder est une erreur
  const effets = session.traiterMessage(partie, `datamonstre/acte1/bouton/${BOUTON_GARDER}`, 'appui');
  assert.equal(deType(effets, 'erreur').length, 1);
  assert.ok(partie.jauge > avant);
});

// Change temporairement le dernier acte jouable le temps d'un test, puis remet la valeur d'origine
function avecDernierActe(valeur, testFn) {
  return () => {
    const origine = config.DERNIER_ACTE;
    config.DERNIER_ACTE = valeur;
    try {
      testFn();
    } finally {
      config.DERNIER_ACTE = origine;
    }
  };
}

test('l\'Acte 1 résolu livre son fragment et la partie passe à l\'Acte 2', avecDernierActe(4, () => {
  const { partie } = session.demarrerPartie();
  const effets = envoyer(partie, SCENARIO_ACTE1);

  assert.deepEqual(deType(effets, 'fragment'), [
    { type: 'fragment', acte: 1, valeur: config.acte1.FRAGMENT, ordre: config.acte1.ORDRE_FRAGMENT },
  ]);
  assert.equal(partie.acteCourant, 2);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'en_cours', acte: 2 }]);
  assert.equal(partie.fragments.length, 1);
  // Actions : badge, chaque notification bien triée, écran, veille (la jauge ne descend pas sous 0)
  assert.equal(partie.jauge, Math.max(0, DEPART - (NOTIFICATIONS.length + 3) * BAISSE_PAR_ACTION));
}));

test('à l\'Acte 2, la présence est traitée et les messages des autres actes sont ignorés', avecDernierActe(4, () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, SCENARIO_ACTE1);

  assert.deepEqual(session.traiterMessage(partie, 'datamonstre/acte2/presence', true), []);
  assert.equal(partie.etatActe.presence, true);

  const ancienActe = session.traiterMessage(partie, 'datamonstre/acte1/bouton/1', 'appui');
  assert.deepEqual(ancienActe.map((e) => e.type), ['ignore']);
}));

test('l\'Acte 2 démarre avec son énigme active', avecDernierActe(4, () => {
  const { partie } = session.demarrerPartie();
  const effets = envoyer(partie, SCENARIO_ACTE1);
  assert.deepEqual(deType(effets, 'enigme').slice(-1), [
    { type: 'enigme', acte: 2, code: 'acte2_autoplay', etat: 'active' },
  ]);
}));

test('l\'Acte 2 se résout avec le temps : tick() fait avancer le délai d\'absence', avecDernierActe(4, () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, SCENARIO_ACTE1);
  envoyer(partie, [['datamonstre/acte2/presence', true], ['datamonstre/acte2/presence', false]]);

  let effets = [];
  for (let s = 0; s < DELAI_ABSENCE_S - 1; s++) effets.push(...session.tick(partie));
  assert.deepEqual(deType(effets, 'fragment'), []);

  // La jauge est déjà à 0 après l'Acte 1 : on la remonte pour voir la baisse
  partie.jauge = 50;
  effets = session.tick(partie);
  assert.deepEqual(deType(effets, 'fragment'), [
    { type: 'fragment', acte: 2, valeur: config.acte2.FRAGMENT, ordre: config.acte2.ORDRE_FRAGMENT },
  ]);
  assert.deepEqual(deType(effets, 'enigme'), [
    { type: 'enigme', acte: 2, code: 'acte2_autoplay', etat: 'resolue' },
    { type: 'enigme', acte: 3, code: 'acte3_brassage', etat: 'active' },
  ]);
  assert.equal(partie.jauge, 50 - BAISSE_PAR_ACTION);
  assert.deepEqual(deType(effets, 'jauge'), [{ type: 'jauge', valeur: 50 - BAISSE_PAR_ACTION, cause: 'action' }]);
  assert.equal(partie.acteCourant, 3);
  assert.equal(partie.fragments.length, 2);
}));

// Jusqu'à la résolution de l'Acte 2 (le même enchaînement que le simulateur)
function jouerJusqueActe3(partie) {
  envoyer(partie, SCENARIO_ACTE1);
  envoyer(partie, [['datamonstre/acte2/presence', true], ['datamonstre/acte2/presence', false]]);
  const effets = [];
  for (let s = 0; s < DELAI_ABSENCE_S; s++) effets.push(...session.tick(partie));
  return effets;
}

test("Prototype : avec DERNIER_ACTE = 2, la résolution de l'Acte 2 donne la victoire", avecDernierActe(2, () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, SCENARIO_ACTE1);
  assert.equal(partie.statut, 'en_cours');
  assert.equal(partie.acteCourant, 2);

  envoyer(partie, [['datamonstre/acte2/presence', true], ['datamonstre/acte2/presence', false]]);
  const effets = [];
  for (let s = 0; s < DELAI_ABSENCE_S; s++) effets.push(...session.tick(partie));

  assert.equal(partie.statut, 'victoire');
  assert.equal(partie.acteCourant, 2);
  assert.deepEqual(partie.fragments.map((f) => f.acte), [1, 2]);
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'victoire', raison: 'acte 2 résolu (dernier acte)' }]);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'victoire', acte: 2 }]);
}));

test("l'Acte 2 résolu ouvre l'Acte 3 : LED vertes, énigme active, état du jeu", () => {
  const { partie } = session.demarrerPartie();
  const effets = jouerJusqueActe3(partie);

  assert.equal(partie.statut, 'en_cours');
  assert.equal(partie.acteCourant, 3);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'en_cours', acte: 3 }]);
  const leds = deType(effets, 'led');
  assert.equal(leds.length, config.acte3.NB_PORTS);
  assert.ok(leds.every((e) => e.acte === 3 && e.valeur === 'vert'));
});

test('Acte 3 : tri des ports puis confirmation donnent la victoire et le fragment 3', avecDernierActe(3, () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe3(partie);
  partie.jauge = 50;

  const effets = envoyer(partie, PORTS_INUTILES.map((n) => [`datamonstre/acte3/port/${n}`, 'debranche']));
  // Chaque débranchement : LED rouge puis baisse de la jauge, avec l'acte précisé
  assert.deepEqual(deType(effets, 'led')[0], { type: 'led', acte: 3, numero: PORTS_INUTILES[0], valeur: 'rouge' });
  assert.equal(partie.jauge, 50 - PORTS_INUTILES.length * BAISSE_PAR_ACTION);
  assert.equal(partie.statut, 'en_cours');

  for (let s = 0; s < DELAI_CONFIRMATION_S; s++) effets.push(...session.tick(partie));
  assert.equal(partie.statut, 'victoire');
  assert.deepEqual(partie.fragments.map((f) => f.acte), [1, 2, 3]);
  assert.deepEqual(deType(effets, 'fragment').slice(-1), [
    { type: 'fragment', acte: 3, valeur: config.acte3.FRAGMENT, ordre: config.acte3.ORDRE_FRAGMENT },
  ]);
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'victoire', raison: 'acte 3 résolu (dernier acte)' }]);
}));

// Jusqu'à la résolution de l'Acte 3 : l'Acte 4 commence
function jouerJusqueActe4(partie) {
  jouerJusqueActe3(partie);
  envoyer(partie, PORTS_INUTILES.map((n) => [`datamonstre/acte3/port/${n}`, 'debranche']));
  const effets = [];
  for (let s = 0; s < DELAI_CONFIRMATION_S; s++) effets.push(...session.tick(partie));
  return effets;
}

test("l'Acte 3 résolu ouvre l'Acte 4 : énigme active, LCD, brouillage, état du jeu", () => {
  const { partie } = session.demarrerPartie();
  partie.jauge = 0;
  const effets = jouerJusqueActe4(partie);

  assert.equal(partie.statut, 'en_cours');
  assert.equal(partie.acteCourant, 4);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'en_cours', acte: 4 }]);
  assert.deepEqual(deType(effets, 'enigme').slice(-1), [
    { type: 'enigme', acte: 4, code: 'acte4_code', etat: 'active' },
  ]);
  assert.deepEqual(deType(effets, 'lcd'), [
    { type: 'lcd', acte: 4, ligne1: "Code d'arret", ligne2: '4 chiffres' },
  ]);
  // La jauge est à 0 : aucun fragment brouillé
  assert.deepEqual(deType(effets, 'brouillage'), [{ type: 'brouillage', acte: 4, actes: [] }]);
});

test("l'Acte 4 brouille les fragments selon la jauge à l'arrivée dans l'acte", () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe3(partie);
  partie.jauge = 80; // les ports inutiles font baisser la jauge de 5 chacun : 65 à l'arrivée
  const effets = envoyer(partie, PORTS_INUTILES.map((n) => [`datamonstre/acte3/port/${n}`, 'debranche']));
  for (let s = 0; s < DELAI_CONFIRMATION_S; s++) effets.push(...session.tick(partie));

  assert.equal(partie.acteCourant, 4);
  // 65 : deux fragments brouillés, les plus récents (actes 2 et 3)
  assert.deepEqual(deType(effets, 'brouillage'), [{ type: 'brouillage', acte: 4, actes: [2, 3] }]);
  assert.deepEqual(deType(effets, 'lcd').map((e) => e.ligne2), ['2 brouilles']);
});

test('Acte 4 : le bon code donne la victoire, sans fragment supplémentaire', () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe4(partie);
  const effets = session.traiterMessage(partie, 'datamonstre/acte4/code', '4271');

  assert.equal(partie.statut, 'victoire');
  assert.deepEqual(partie.fragments.map((f) => f.acte), [1, 2, 3]);
  assert.deepEqual(deType(effets, 'enigme'), [{ type: 'enigme', acte: 4, code: 'acte4_code', etat: 'resolue' }]);
  assert.deepEqual(deType(effets, 'lcd'), [{ type: 'lcd', acte: 4, ligne1: 'Code accepte', ligne2: 'Monstre arrete' }]);
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'victoire', raison: 'acte 4 résolu (dernier acte)' }]);
  assert.deepEqual(deType(effets, 'fragment'), []);
  // Le message de victoire est le dernier à partir : l'écran reçoit l'état final
  assert.deepEqual(effets.slice(-2).map((e) => e.type), ['fin', 'etat_jeu']);
});

test("Acte 4 : un code faux fait monter la jauge, est compté, et n'arrête pas la partie", () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe4(partie);
  partie.jauge = 40;
  partie.secondesSansAction = 9;

  const effets = session.traiterMessage(partie, 'datamonstre/acte4/code', '1234');
  assert.equal(partie.statut, 'en_cours');
  assert.equal(partie.jauge, 40 + config.jauge.HAUSSE_PAR_ERREUR);
  assert.equal(partie.secondesSansAction, 9);
  assert.deepEqual(deType(effets, 'erreur').map((e) => e.acte), [4]);
  assert.deepEqual(deType(effets, 'lcd'), [{ type: 'lcd', acte: 4, ligne1: 'Code refuse', ligne2: 'Essayez encore' }]);

  // Les essais sont illimités : le bon code passe ensuite
  session.traiterMessage(partie, 'datamonstre/acte4/code', '9999');
  session.traiterMessage(partie, 'datamonstre/acte4/code', '4271');
  assert.equal(partie.statut, 'victoire');
});

test("à l'Acte 4, la jauge pleine donne la défaite", () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe4(partie);
  partie.jauge = 99.9;
  partie.secondesSansAction = 1000;

  const effets = session.tick(partie);
  assert.equal(partie.statut, 'defaite');
  assert.deepEqual(deType(effets, 'fin').map((e) => e.raison), ['jauge pleine']);
});

test("Acte 3 : une erreur fait monter la jauge, est comptée, et ne remet pas l'inactivité à zéro", () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe3(partie);
  partie.jauge = 50;
  partie.secondesSansAction = 7;

  const effets = session.traiterMessage(partie, `datamonstre/acte3/port/${PORTS_ACTIFS[0]}`, 'debranche');
  assert.equal(partie.jauge, 50 + config.jauge.HAUSSE_PAR_ERREUR);
  assert.equal(partie.secondesSansAction, 7);
  assert.deepEqual(deType(effets, 'jauge'), [{ type: 'jauge', valeur: partie.jauge, cause: 'erreur' }]);
  assert.deepEqual(deType(effets, 'erreur'), [
    { type: 'erreur', acte: 3, raison: `port ${PORTS_ACTIFS[0]} : liaison encore active débranchée` },
  ]);
});

test("à l'Acte 3, les messages des actes précédents sont ignorés", () => {
  const { partie } = session.demarrerPartie();
  jouerJusqueActe3(partie);
  const effets = session.traiterMessage(partie, 'datamonstre/acte2/presence', true);
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
});

test('la jauge pleine donne la défaite à l\'Acte 2, et l\'acte n\'avance plus', avecDernierActe(4, () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, SCENARIO_ACTE1);
  envoyer(partie, [['datamonstre/acte2/presence', true], ['datamonstre/acte2/presence', false]]);
  partie.jauge = 99.9;
  partie.secondesSansAction = 1000;

  const effets = session.tick(partie);
  assert.equal(partie.statut, 'defaite');
  assert.deepEqual(deType(effets, 'fin').map((e) => e.raison), ['jauge pleine']);
  assert.equal(partie.etatActe.absenceS, 0);
}));

test('avec DERNIER_ACTE = 1, le scénario de l\'Acte 1 donne la victoire', avecDernierActe(1, () => {
  const { partie } = session.demarrerPartie();
  const effets = envoyer(partie, SCENARIO_ACTE1);

  assert.equal(partie.statut, 'victoire');
  assert.equal(partie.acteCourant, 1);
  // Le fragment est collecté avant la fin, puis la partie se termine
  assert.deepEqual(effets.slice(-3).map((e) => e.type), ['fragment', 'fin', 'etat_jeu']);
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'victoire', raison: 'acte 1 résolu (dernier acte)' }]);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'victoire', acte: 1 }]);
}));

test('après la victoire, le temps s\'arrête et les messages sont ignorés', avecDernierActe(1, () => {
  const { partie } = session.demarrerPartie();
  envoyer(partie, SCENARIO_ACTE1);
  const tempsRestant = partie.tempsRestantS;

  assert.deepEqual(session.tick(partie), []);
  assert.equal(partie.tempsRestantS, tempsRestant);
  const effets = session.traiterMessage(partie, 'datamonstre/acte1/bouton/1', 'appui');
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
}));

test("la valeur par défaut est DERNIER_ACTE = 4 (la partie se termine par le code final)", () => {
  assert.equal(config.DERNIER_ACTE, 4);
});

test('un message d\'un acte qui n\'est pas en cours est ignoré', () => {
  const { partie } = session.demarrerPartie();
  const effets = session.traiterMessage(partie, 'datamonstre/acte3/port/1', 'debranche');
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
});

test('un topic inattendu est ignoré', () => {
  const { partie } = session.demarrerPartie();
  const effets = session.traiterMessage(partie, 'datamonstre/jeu/etat', {});
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
});

test('défaite quand la jauge atteint le maximum', () => {
  const { partie } = session.demarrerPartie();
  let effets = [];
  let secondes = 0;
  while (partie.statut === 'en_cours') {
    effets = session.tick(partie);
    secondes++;
  }
  assert.equal(partie.statut, 'defaite');
  assert.ok(secondes < config.DUREE_PARTIE_S, 'la jauge doit être pleine avant la fin du temps');
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'defaite', raison: 'jauge pleine' }]);
  assert.deepEqual(deType(effets, 'etat_jeu'), [{ type: 'etat_jeu', statut: 'defaite', acte: 1 }]);
});

test('défaite quand le temps est écoulé', () => {
  const { partie } = session.demarrerPartie();
  // On avance directement à la dernière seconde, la jauge restant basse
  partie.tempsRestantS = 1;
  const effets = session.tick(partie);
  assert.equal(partie.statut, 'defaite');
  assert.deepEqual(deType(effets, 'fin'), [{ type: 'fin', statut: 'defaite', raison: 'temps écoulé' }]);
});

test('après la fin, plus rien n\'est traité', () => {
  const { partie } = session.demarrerPartie();
  partie.tempsRestantS = 1;
  session.tick(partie);

  assert.deepEqual(session.tick(partie), []);
  assert.equal(partie.tempsRestantS, 0);

  const effets = session.traiterMessage(partie, 'datamonstre/acte1/badge', BADGE);
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
  assert.equal(partie.jauge, DEPART);
});
