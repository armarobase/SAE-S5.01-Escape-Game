// Accès à la table score
const pool = require('./pool');
const config = require('../game/config');

// Formule provisoire (valeurs dans game/config.js, `score`), à valider avec l'équipe (game design).
// Elle dépend de la durée de la partie : finir plus vite que le temps imparti rapporte des points,
// quelle que soit cette durée.
function calculerPoints({ victoire, tempsS, nbErreurs, jaugeFinale, dureeLimiteS }) {
  if (!victoire) return 0;
  const { BASE_VICTOIRE, BONUS_TEMPS_MAX, BONUS_JAUGE_MAX, PENALITE_ERREUR } = config.score;
  const partTempsRestant = Math.max(0, Math.min(1, 1 - tempsS / dureeLimiteS));
  const partJaugeLibre = Math.max(0, Math.min(1, 1 - jaugeFinale / config.jauge.MAX));
  const points = BASE_VICTOIRE
    + BONUS_TEMPS_MAX * partTempsRestant
    + BONUS_JAUGE_MAX * partJaugeLibre
    - PENALITE_ERREUR * nbErreurs;
  return Math.max(0, Math.round(points));
}

// Crée le score d'une session terminée (une seule fois par session)
async function enregistrerScore(session) {
  const tempsS = Math.round((new Date(session.fin_le) - new Date(session.debut_le)) / 1000);
  const victoire = session.statut === 'victoire';
  const points = calculerPoints({
    victoire, tempsS, nbErreurs: session.nb_erreurs, jaugeFinale: session.jauge, dureeLimiteS: session.duree_limite_s,
  });
  const { rows } = await pool.query(
    `INSERT INTO score (session_id, temps_s, nb_erreurs, jauge_finale, victoire, points)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (session_id) DO NOTHING RETURNING *`,
    [session.id, tempsS, session.nb_erreurs, session.jauge, victoire, points],
  );
  return rows[0] || null;
}

async function listerScores() {
  const { rows } = await pool.query('SELECT * FROM score ORDER BY points DESC, temps_s ASC');
  return rows;
}

module.exports = { calculerPoints, enregistrerScore, listerScores };
