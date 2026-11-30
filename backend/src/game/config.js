// Valeurs de game design, réunies dans un seul fichier pour les régler facilement.
// Elles sont provisoires : à valider avec l'équipe (docs/mqtt.md section 9, docs/GDD.md).

module.exports = {
  // Durée d'une partie : 25 min (proposition du 27/11, à valider avec Yassine et Ali ; le GDD
  // prévoyait 40 min). Attention, la base met 1800 s (30 min) par défaut :
  // cette valeur doit être passée explicitement à la création de la session.
  DUREE_PARTIE_S: 25 * 60,

  // Dernier acte jouable : sa résolution donne la victoire.
  // 4 : la partie complète se termine par la saisie du code final (Acte 4).
  // Remettre 2 pour rejouer la démo du jalon Prototype (victoire à la fin de l'Acte 2).
  DERNIER_ACTE: 4,

  jauge: {
    MIN: 0,
    MAX: 100, // la base impose une jauge entre 0 et 100
    // Le monstre est déjà "gros" à l'arrivée : la pression se fait sentir tout de suite
    DEPART: 30,
    // La jauge monte quand les joueurs restent inactifs (GDD §2.1) : 0,2 point par seconde
    // après 15 s sans action. Sans rien faire, elle passe de 30 à 100 en 6 min environ.
    // Avec DELAI_INACTIVITE_S à 0, la jauge monte en continu.
    MONTEE_INACTIVITE_PAR_S: 0.2,
    DELAI_INACTIVITE_S: 15,
    // Baisse pour une action utile (couper une notification, résoudre une énigme...)
    BAISSE_PAR_ACTION: 5,
    // Pénalité pour une erreur (mauvais code, mauvais câble...)
    HAUSSE_PAR_ERREUR: 3,
  },

  // Score d'une victoire (0 en cas de défaite), sur 1000 points au maximum :
  //   base + bonus de temps (proportionnel au temps restant) + bonus de jauge (proportionnel à
  //   la place laissée au monstre) - pénalité par erreur, sans descendre sous 0.
  // Formule proportionnelle à la durée de la partie : elle reste juste si la durée change.
  // Provisoire, à valider avec Yassine (game design).
  score: {
    BASE_VICTOIRE: 200,
    BONUS_TEMPS_MAX: 500,
    BONUS_JAUGE_MAX: 300,
    PENALITE_ERREUR: 40,
  },

  acte1: {
    // Nombre de boutons et de notifications (docs/mqtt.md section 9).
    // Doit rester identique aux boutons déclarés dans database/migrations/002_capteurs.sql :
    // modifier les deux ensemble, sinon les valeurs du bouton en trop ne sont pas enregistrées en base.
    NB_BOUTONS: 3,
    // Identifiants des badges acceptés (celui du simulateur, en attendant les vrais badges)
    BADGES_AUTORISES: ['04A1B2C3', '1D00CC4C6E'],
    // Luminosité considérée comme baissée quand le slider passe sous cette valeur (0 à 100)
    SEUIL_SLIDER: 20,
    // Capteur considéré comme couvert sous cette valeur (0 à 100). Une main fait tomber
    // la mesure presque à 0 : on garde une marge pour une salle peu éclairée.
    SEUIL_LUMIERE: 15,
    // Fragment du code final livré à la fin de l'acte, et sa place dans le code assemblé.
    // Code de 4 chiffres pour 3 actes : par exemple "4" / "27" / "1".
    FRAGMENT: '4',
    ORDRE_FRAGMENT: 1,

    // --- Énigme "Notifications push" : trier les notifications qui arrivent à l'écran ---
    // Valeurs provisoires (proposition du 27/11), à valider avec Yassine et Ali.
    // Rôle des boutons pendant le tri (le 3e bouton n'a pas de rôle dans cette énigme)
    BOUTON_GARDER: 1,
    BOUTON_SUPPRIMER: 2,
    // Une nouvelle notification arrive toutes les N secondes, tant qu'il en reste à envoyer
    INTERVALLE_NOTIFICATION_S: 4,
    // Notifications déjà en attente quand l'énigme commence (au badge)
    NOTIFICATIONS_AU_DEPART: 2,
    // Toutes les N secondes, chaque notification en attente fait grossir le monstre de ce nombre de points
    POIDS_NOTIFICATION_EN_ATTENTE: 0.5,
    // Pendant l'Acte 1, la montée par inactivité est réduite (les notifications font déjà pression)
    FACTEUR_INACTIVITE: 0.25,
    // Notifications à trier, dans leur ordre d'arrivée. utile : true = à garder, false = à supprimer.
    // Seuls les identifiants sont ici : les textes affichés sont écrits dans le frontend (Adam),
    // comme pour les documents narratifs. Liste et réponses à valider avec Yassine et Ali.
    NOTIFICATIONS: [
      { id: 'promo_soldes', utile: false },
      { id: 'alerte_securite_serveur', utile: true },
      { id: 'reseau_social_like', utile: false },
      { id: 'jeu_mobile_bonus', utile: false },
      { id: 'messagerie_equipe_panne', utile: true },
      { id: 'newsletter_inconnue', utile: false },
      { id: 'video_suggeree', utile: false },
      { id: 'alerte_temperature_salle', utile: true },
      { id: 'reseau_social_story', utile: false },
      { id: 'demande_validation_responsable', utile: true },
    ],
  },

  acte2: {
    // Durée d'absence continue devant l'écran avant de considérer la salle vide (docs/mqtt.md §3).
    // Le PIR ne détecte que le mouvement : des joueurs immobiles peuvent passer pour absents.
    // Trop court, l'énigme se résout sans que les joueurs aient compris ; trop long, elle
    // frustre. À régler lors des essais en conditions réelles (risque PIR du GDD §6).
    DELAI_ABSENCE_S: 10,
    // Fragment du code final livré à la fin de l'acte, et sa place dans le code assemblé
    // (voir acte1 : "4" / "27" / "1").
    FRAGMENT: '27',
    ORDRE_FRAGMENT: 2,
  },

  acte3: {
    // Nombre de ports du panneau de brassage (docs/mqtt.md section 9).
    // Doit rester identique aux ports déclarés dans database/migrations/002_capteurs.sql :
    // modifier les deux ensemble, sinon les valeurs du port en trop ne sont pas enregistrées en base.
    NB_PORTS: 4,
    // Ports dont la liaison est encore utile : ils doivent rester branchés. Tous les autres
    // sont à débrancher. D'après le mail acte3_mail_reseau (3 liaisons oubliées : projet de test,
    // sauvegarde en double, serveur de démonstration), seul le port 1 sert encore.
    // À garder cohérent avec le plan de câblage placé dans le décor.
    PORTS_ACTIFS: [1],
    // Durée pendant laquelle la bonne configuration doit rester stable avant de résoudre l'énigme.
    // Évite de valider sur un faux contact ou un câble qu'on effleure. 0 : résolution immédiate.
    DELAI_CONFIRMATION_S: 2,
    // Fragment du code final livré à la fin de l'acte, et sa place dans le code assemblé
    // (voir acte1 : "4" / "27" / "1").
    FRAGMENT: '1',
    ORDRE_FRAGMENT: 3,
  },

  // Acte 4 : pas de réglage propre. Le code attendu est l'assemblage des fragments des actes 1 à 3
  // (FRAGMENT et ORDRE_FRAGMENT ci-dessus), et le brouillage dépend de la jauge (game/jauge.js).

  // Documents narratifs (logs, mails) affichés sur l'écran de jeu (contrat frontend/websocket.md).
  // Le texte est écrit dans le frontend ; ici, on décide seulement QUAND chaque document est débloqué.
  // C'est une décision de game design, provisoire (à valider avec Adam) :
  //   debloqueQuand: { acteResolu: 1 }                 quand toutes les énigmes de l'Acte 1 sont résolues
  //   debloqueQuand: { enigmeResolue: 'acte1_badge' }  dès qu'une énigme précise est résolue
  // fragmentActe : le document contient le fragment de code de cet acte (affiché dès qu'il est collecté).
  DOCUMENTS: [
    { id: 'acte1_log_notifications', debloqueQuand: { acteResolu: 1 } },
    { id: 'acte1_mail_dsi', debloqueQuand: { acteResolu: 1 }, fragmentActe: 1 },
    { id: 'acte2_log_autoplay', debloqueQuand: { acteResolu: 2 }, fragmentActe: 2 },
    { id: 'acte2_mail_marketing', debloqueQuand: { acteResolu: 2 } },
    { id: 'acte3_mail_reseau', debloqueQuand: { acteResolu: 3 }, fragmentActe: 3 },
    { id: 'acte3_log_ports', debloqueQuand: { acteResolu: 3 } },
    // Dès que l'Acte 4 commence (proposition, à valider avec Yassine, Ali et Adam)
    { id: 'acte4_alerte', debloqueQuand: { enigmeDebloquee: 'acte4_code' } },
  ],
};
