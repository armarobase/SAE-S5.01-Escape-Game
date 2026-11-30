const test = require('node:test');
const assert = require('node:assert/strict');
const acte4 = require('../src/game/actes/acte4');
const config = require('../src/game/config');

const { CODES, ACTIVE, RESOLUE } = acte4;
const deType = (effets, type) => effets.filter((e) => e.type === type);
const saisir = (etat, code) => acte4.traiterMessage(etat, 'code', code);

test('le code attendu assemble les fragments des actes 1 à 3 dans leur ordre', () => {
  assert.equal(acte4.codeAttendu(), '4271');
});

test("le code attendu suit l'ordre d'assemblage de config.js, pas l'ordre des actes", () => {
  const { acte1, acte2, acte3 } = config;
  const origine = [acte1.ORDRE_FRAGMENT, acte2.ORDRE_FRAGMENT, acte3.ORDRE_FRAGMENT];
  [acte1.ORDRE_FRAGMENT, acte2.ORDRE_FRAGMENT, acte3.ORDRE_FRAGMENT] = [3, 1, 2];
  try {
    assert.equal(acte4.codeAttendu(), '2714');
  } finally {
    [acte1.ORDRE_FRAGMENT, acte2.ORDRE_FRAGMENT, acte3.ORDRE_FRAGMENT] = origine;
  }
});

test("au démarrage, l'énigme est active et le LCD affiche la consigne", () => {
  const { etat, effets } = acte4.demarrer(0);
  assert.equal(etat.enigmes[CODES.code], ACTIVE);
  assert.deepEqual(deType(effets, 'enigme'), [{ type: 'enigme', code: 'acte4_code', etat: ACTIVE }]);
  assert.deepEqual(deType(effets, 'lcd'), [{ type: 'lcd', ligne1: "Code d'arret", ligne2: '4 chiffres' }]);
});

test('le brouillage suit la jauge à l\'arrivée : 0, 1, 2 puis 3 fragments, les plus récents d\'abord', () => {
  const brouillage = (jauge) => deType(acte4.demarrer(jauge).effets, 'brouillage')[0].actes;
  assert.deepEqual(brouillage(10), []);
  assert.deepEqual(brouillage(30), [3]);
  assert.deepEqual(brouillage(60), [2, 3]);
  assert.deepEqual(brouillage(90), [1, 2, 3]);
});

test('le LCD annonce le nombre de fragments brouillés, au singulier et au pluriel', () => {
  const ligne2 = (jauge) => deType(acte4.demarrer(jauge).effets, 'lcd')[0].ligne2;
  assert.equal(ligne2(30), '1 brouille');
  assert.equal(ligne2(60), '2 brouilles');
  assert.equal(ligne2(90), '3 brouilles');
});

test('les messages du LCD tiennent dans 16 caractères, sans accents', () => {
  const { etat, effets } = acte4.demarrer(90);
  const messages = [...deType(effets, 'lcd'), ...deType(saisir(etat, '0000'), 'lcd'), ...deType(saisir(etat, '4271'), 'lcd')];
  assert.equal(messages.length, 3);
  for (const { ligne1, ligne2 } of messages) {
    assert.ok(ligne1.length <= 16 && ligne2.length <= 16, `${ligne1} / ${ligne2}`);
    assert.match(ligne1 + ligne2, /^[\x20-\x7e]*$/);
  }
});

test('un code faux est une erreur et affiche "Code refuse", sans résoudre', () => {
  const { etat } = acte4.demarrer(0);
  const effets = saisir(etat, '1234');
  assert.deepEqual(effets.map((e) => e.type), ['erreur', 'lcd']);
  assert.equal(effets[1].ligne1, 'Code refuse');
  assert.equal(etat.enigmes[CODES.code], ACTIVE);
  assert.equal(etat.nbEssais, 1);
});

test('un code de la mauvaise longueur est refusé comme un code faux', () => {
  const { etat } = acte4.demarrer(0);
  assert.equal(deType(saisir(etat, '427'), 'erreur').length, 1);
  assert.equal(deType(saisir(etat, '42711'), 'erreur').length, 1);
  assert.equal(etat.nbEssais, 2);
});

test('les essais sont illimités : plusieurs codes faux, puis le bon', () => {
  const { etat } = acte4.demarrer(0);
  for (let i = 0; i < 10; i++) assert.equal(deType(saisir(etat, '0000'), 'erreur').length, 1);
  const effets = saisir(etat, '4271');
  assert.deepEqual(deType(effets, 'enigme'), [{ type: 'enigme', code: 'acte4_code', etat: RESOLUE }]);
  assert.equal(etat.nbEssais, 11);
});

test("le bon code résout l'énigme, fait baisser la jauge et termine l'acte sans fragment", () => {
  const { etat } = acte4.demarrer(0);
  const effets = saisir(etat, '4271');
  assert.deepEqual(effets.map((e) => e.type), ['enigme', 'action', 'lcd', 'acte_resolu']);
  assert.deepEqual(deType(effets, 'acte_resolu'), [{ type: 'acte_resolu', acte: 4 }]);
  assert.equal(etat.resolu, true);
});

test('une fois résolue, l\'énigme ignore les codes suivants', () => {
  const { etat } = acte4.demarrer(0);
  saisir(etat, '4271');
  assert.deepEqual(saisir(etat, '4271').map((e) => e.type), ['ignore']);
});

test('un message inattendu est ignoré sans effet sur la partie', () => {
  const { etat } = acte4.demarrer(0);
  assert.deepEqual(acte4.traiterMessage(etat, 'joystick', 'haut').map((e) => e.type), ['ignore']);
  assert.deepEqual(saisir(etat, 4271).map((e) => e.type), ['ignore']);
  assert.deepEqual(saisir(etat, '42a1').map((e) => e.type), ['ignore']);
  assert.equal(etat.nbEssais, 0);
});
