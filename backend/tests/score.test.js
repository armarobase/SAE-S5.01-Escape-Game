const test = require('node:test');
const assert = require('node:assert/strict');
const { calculerPoints } = require('../src/db/scores');
const config = require('../src/game/config');

const DUREE = config.DUREE_PARTIE_S;
const partie = (surcharge) => ({
  victoire: true, tempsS: 0, nbErreurs: 0, jaugeFinale: 0, dureeLimiteS: DUREE, ...surcharge,
});

test('une défaite ne rapporte aucun point', () => {
  assert.equal(calculerPoints(partie({ victoire: false })), 0);
});

test('la partie parfaite (instantanée, sans erreur, jauge à 0) vaut 1000 points', () => {
  assert.equal(calculerPoints(partie({})), 1000);
});

test('une victoire à la dernière seconde, jauge pleine, rapporte encore la base', () => {
  assert.equal(calculerPoints(partie({ tempsS: DUREE, jaugeFinale: config.jauge.MAX })), config.score.BASE_VICTOIRE);
});

test('finir plus vite rapporte plus de points', () => {
  assert.ok(calculerPoints(partie({ tempsS: 600 })) > calculerPoints(partie({ tempsS: 1200 })));
});

test('une jauge plus basse rapporte plus de points', () => {
  assert.ok(calculerPoints(partie({ jaugeFinale: 20 })) > calculerPoints(partie({ jaugeFinale: 70 })));
});

test('chaque erreur retire la pénalité, sans descendre sous 0', () => {
  const sansErreur = calculerPoints(partie({ tempsS: 900 }));
  assert.equal(calculerPoints(partie({ tempsS: 900, nbErreurs: 3 })), sansErreur - 3 * config.score.PENALITE_ERREUR);
  assert.equal(calculerPoints(partie({ tempsS: DUREE, jaugeFinale: 100, nbErreurs: 50 })), 0);
});

test('le score est proportionnel à la durée de la partie (même part de temps restant, même score)', () => {
  assert.equal(
    calculerPoints(partie({ tempsS: DUREE / 2 })),
    calculerPoints(partie({ tempsS: 1200, dureeLimiteS: 2400 })),
  );
});

test('un temps supérieur à la durée ne donne pas de points négatifs ni de bonus', () => {
  assert.equal(calculerPoints(partie({ tempsS: DUREE * 2, jaugeFinale: 100 })), config.score.BASE_VICTOIRE);
});
