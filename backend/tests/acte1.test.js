const test = require('node:test');
const assert = require('node:assert/strict');
const acte1 = require('../src/game/actes/acte1');
const config = require('../src/game/config');

const { CODES, VERROUILLEE, ACTIVE, RESOLUE, LED_TEMOIN } = acte1;
const BADGE = config.acte1.BADGES_AUTORISES[0];
const {
  BOUTON_GARDER, BOUTON_SUPPRIMER, NOTIFICATIONS, NOTIFICATIONS_AU_DEPART, INTERVALLE_NOTIFICATION_S,
  POIDS_NOTIFICATION_EN_ATTENTE,
} = config.acte1;

// Petits utilitaires pour lire les effets renvoyés
const deType = (effets, type) => effets.filter((e) => e.type === type);
const nbActions = (effets) => deType(effets, 'action').length;
const bon = (n) => `bouton/${n.utile ? BOUTON_GARDER : BOUTON_SUPPRIMER}`;
const mauvais = (n) => `bouton/${n.utile ? BOUTON_SUPPRIMER : BOUTON_GARDER}`;

// Acte démarré avec le badge déjà scanné
function apresBadge() {
  const { etat } = acte1.demarrer();
  acte1.traiterMessage(etat, 'badge', BADGE);
  return etat;
}

// Fait passer n secondes et renvoie tous les effets produits
function attendre(etat, secondes) {
  let effets = [];
  for (let s = 0; s < secondes; s++) effets = effets.concat(acte1.tick(etat));
  return effets;
}

// ---------- Badge, écran, veille ----------

test('au démarrage, seul le badge est actif et les LED sont éteintes', () => {
  const { etat, effets } = acte1.demarrer();
  assert.equal(etat.enigmes[CODES.badge], ACTIVE);
  assert.equal(etat.enigmes[CODES.notifications], VERROUILLEE);
  assert.equal(etat.enigmes[CODES.ecran], VERROUILLEE);
  assert.equal(etat.enigmes[CODES.veille], VERROUILLEE);
  assert.ok(deType(effets, 'led').every((e) => e.valeur === 'off'));
});

test('un badge non autorisé est ignoré, sans pénalité', () => {
  const { etat } = acte1.demarrer();
  const effets = acte1.traiterMessage(etat, 'badge', 'INCONNU');
  assert.equal(deType(effets, 'ignore').length, 1);
  assert.equal(nbActions(effets), 0);
  assert.equal(etat.enigmes[CODES.badge], ACTIVE);
});

test('le bon badge résout la console, débloque les autres énigmes et lance le tri', () => {
  const { etat } = acte1.demarrer();
  const effets = acte1.traiterMessage(etat, 'badge', BADGE);
  assert.equal(etat.enigmes[CODES.badge], RESOLUE);
  assert.equal(etat.enigmes[CODES.notifications], ACTIVE);
  assert.equal(etat.enigmes[CODES.ecran], ACTIVE);
  assert.equal(etat.enigmes[CODES.veille], ACTIVE);
  assert.equal(nbActions(effets), 1);
  // Les boutons "garder" et "supprimer" s'allument, les premières notifications arrivent
  assert.deepEqual(
    deType(effets, 'led').filter((e) => e.valeur === 'on').map((e) => e.numero).sort(),
    [BOUTON_GARDER, BOUTON_SUPPRIMER, LED_TEMOIN].sort(),
  );
  assert.deepEqual(deType(effets, 'notifications')[0], {
    type: 'notifications',
    file: NOTIFICATIONS.slice(0, NOTIFICATIONS_AU_DEPART).map((n) => n.id),
    triees: 0,
    total: NOTIFICATIONS.length,
  });
});

test('un second badge est ignoré (énigme déjà résolue)', () => {
  const etat = apresBadge();
  const effets = acte1.traiterMessage(etat, 'badge', BADGE);
  assert.equal(deType(effets, 'ignore').length, 1);
  assert.equal(nbActions(effets), 0);
});

test("l'écran est résolu quand le slider passe sous le seuil", () => {
  const etat = apresBadge();
  const auDessus = acte1.traiterMessage(etat, 'slider', config.acte1.SEUIL_SLIDER);
  assert.equal(etat.enigmes[CODES.ecran], ACTIVE);
  assert.equal(nbActions(auDessus), 0);

  const enDessous = acte1.traiterMessage(etat, 'slider', config.acte1.SEUIL_SLIDER - 1);
  assert.equal(etat.enigmes[CODES.ecran], RESOLUE);
  assert.equal(nbActions(enDessous), 1);
});

test('la mise en veille est résolue quand le capteur de lumière est couvert', () => {
  const etat = apresBadge();
  acte1.traiterMessage(etat, 'lumiere', 80);
  assert.equal(etat.enigmes[CODES.veille], ACTIVE);
  acte1.traiterMessage(etat, 'lumiere', 5);
  assert.equal(etat.enigmes[CODES.veille], RESOLUE);
});

test('un slider baissé avant le badge est pris en compte dès le badge', () => {
  const { etat } = acte1.demarrer();
  const avant = acte1.traiterMessage(etat, 'slider', 0);
  assert.equal(deType(avant, 'ignore').length, 1);

  acte1.traiterMessage(etat, 'badge', BADGE);
  assert.equal(etat.enigmes[CODES.ecran], RESOLUE);
});

// ---------- Tri des notifications ----------

test('avant le badge, aucun tri ni aucune notification', () => {
  const { etat } = acte1.demarrer();
  const effets = acte1.traiterMessage(etat, `bouton/${BOUTON_GARDER}`, 'appui');
  assert.equal(deType(effets, 'ignore').length, 1);
  assert.deepEqual(attendre(etat, INTERVALLE_NOTIFICATION_S * 3), []);
});

test('un bon tri calme le monstre, avec un éclat sur le bouton pressé', () => {
  const etat = apresBadge();
  const effets = acte1.traiterMessage(etat, bon(NOTIFICATIONS[0]), 'appui');
  assert.equal(nbActions(effets), 1);
  assert.deepEqual(deType(effets, 'erreur'), []);
  assert.equal(deType(effets, 'eclat').length, 1);
  assert.equal(etat.tri.triees, 1);
  assert.equal(etat.tri.file[0], NOTIFICATIONS[1].id);
});

test('un mauvais tri est une erreur (garder une inutile ou supprimer une utile)', () => {
  const etat = apresBadge();
  const effets = acte1.traiterMessage(etat, mauvais(NOTIFICATIONS[0]), 'appui');
  assert.equal(nbActions(effets), 0);
  assert.equal(deType(effets, 'erreur').length, 1);
  // La notification est quand même retirée : la suivante arrive
  assert.equal(etat.tri.triees, 1);
});

test('le 3e bouton n\'a pas de rôle dans le tri', () => {
  const etat = apresBadge();
  const effets = acte1.traiterMessage(etat, `bouton/${LED_TEMOIN}`, 'appui');
  assert.deepEqual(effets.map((e) => e.type), ['ignore']);
  assert.equal(etat.tri.triees, 0);
});

test('une notification arrive toutes les INTERVALLE_NOTIFICATION_S secondes', () => {
  const etat = apresBadge();
  assert.equal(etat.tri.file.length, NOTIFICATIONS_AU_DEPART);
  assert.deepEqual(attendre(etat, INTERVALLE_NOTIFICATION_S - 1), []);
  attendre(etat, 1);
  assert.equal(etat.tri.file.length, NOTIFICATIONS_AU_DEPART + 1);
});

test('les notifications en attente font grossir le monstre, d\'autant plus que la file est longue', () => {
  const etat = apresBadge();
  const effets = attendre(etat, INTERVALLE_NOTIFICATION_S);
  assert.deepEqual(deType(effets, 'pollution'), [
    { type: 'pollution', points: POIDS_NOTIFICATION_EN_ATTENTE * NOTIFICATIONS_AU_DEPART },
  ]);
});

test('quand la file est vide, la notification suivante arrive tout de suite', () => {
  const etat = apresBadge();
  for (let i = 0; i < NOTIFICATIONS_AU_DEPART; i++) acte1.traiterMessage(etat, bon(NOTIFICATIONS[i]), 'appui');
  assert.deepEqual(etat.tri.file, [NOTIFICATIONS[NOTIFICATIONS_AU_DEPART].id]);
});

test('toutes les notifications triées : énigme résolue, LED éteintes, appuis suivants ignorés', () => {
  const etat = apresBadge();
  let effets = [];
  for (const n of NOTIFICATIONS) effets = effets.concat(acte1.traiterMessage(etat, bon(n), 'appui'));
  assert.equal(etat.enigmes[CODES.notifications], RESOLUE);
  assert.equal(nbActions(effets), NOTIFICATIONS.length);
  assert.ok(deType(effets, 'led').slice(-3).every((e) => e.valeur === 'off'));
  assert.deepEqual(attendre(etat, INTERVALLE_NOTIFICATION_S), []);

  const apres = acte1.traiterMessage(etat, `bouton/${BOUTON_GARDER}`, 'appui');
  assert.deepEqual(apres.map((e) => e.type), ['ignore']);
});

// ---------- Robustesse et scénario complet ----------

test('les valeurs invalides sont ignorées sans changer l\'état', () => {
  const etat = apresBadge();
  const messages = [
    ['slider', 150],
    ['slider', '10'],
    ['lumiere', -1],
    ['bouton/4', 'appui'],
    ['bouton/abc', 'appui'],
    ['bouton/1', 'relache'],
    ['inconnu', 1],
  ];
  for (const [element, valeur] of messages) {
    const effets = acte1.traiterMessage(etat, element, valeur);
    assert.deepEqual(effets.map((e) => e.type), ['ignore'], `${element} = ${valeur}`);
  }
  assert.equal(etat.enigmes[CODES.ecran], ACTIVE);
  assert.equal(etat.tri.triees, 0);
});

test('le scénario du simulateur résout l\'acte et livre le fragment une seule fois', () => {
  const { etat } = acte1.demarrer();
  const scenario = [
    ['badge', BADGE],
    ...NOTIFICATIONS.map((n) => [bon(n), 'appui']),
    ['slider', 100], ['slider', 0],
    ['lumiere', 80], ['lumiere', 5],
  ];
  const tousLesEffets = scenario.flatMap(([element, valeur]) => acte1.traiterMessage(etat, element, valeur));

  assert.deepEqual(deType(tousLesEffets, 'acte_resolu'), [
    { type: 'acte_resolu', acte: 1, fragment: config.acte1.FRAGMENT, ordre: config.acte1.ORDRE_FRAGMENT },
  ]);
  // badge + chaque notification bien triée + écran + veille
  assert.equal(nbActions(tousLesEffets), NOTIFICATIONS.length + 3);
  assert.equal(etat.resolu, true);
});
