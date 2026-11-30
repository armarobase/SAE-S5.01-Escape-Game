// Scénarios du simulateur : une liste d'étapes par mode, jouées dans l'ordre.
// Chaque étape : { libelle, topic, valeur, qos } (voir docs/mqtt.md).
// Une étape avec "brut" envoie ce texte tel quel, sans le format JSON du contrat
// (sert uniquement à tester les messages invalides).
// Pour ajouter un acte : créer un tableau acte2, acte3... et l'exporter en bas.

// Valeurs encore à valider avec l'équipe (docs/mqtt.md, section 9)
const BADGE_TEST = '04A1B2C3';

// Liste des notifications et rôle des boutons : lus dans la configuration du backend, pour que
// le simulateur trie toujours correctement même si l'équipe change la liste
const { acte1: reglagesActe1 } = require('../../backend/src/game/config');
const { codeAttendu } = require('../../backend/src/game/actes/acte4');

// Acte 1 : alerte surcharge (tutoriel)
const acte1 = [
  { libelle: 'Scan du badge RFID', topic: 'datamonstre/acte1/badge', valeur: BADGE_TEST, qos: 1 },
];

// Tri des notifications, dans leur ordre d'arrivée : garder les utiles, supprimer les autres
for (const notification of reglagesActe1.NOTIFICATIONS) {
  const numero = notification.utile ? reglagesActe1.BOUTON_GARDER : reglagesActe1.BOUTON_SUPPRIMER;
  acte1.push({
    libelle: `${notification.utile ? 'Garder' : 'Supprimer'} la notification ${notification.id}`,
    topic: `datamonstre/acte1/bouton/${numero}`,
    valeur: 'appui',
    qos: 1,
  });
}

// Le slider de luminosité baisse par étapes (variation de plus de 5 à chaque fois)
for (const niveau of [100, 75, 50, 25, 0]) {
  acte1.push({ libelle: `Slider à ${niveau}`, topic: 'datamonstre/acte1/slider', valeur: niveau, qos: 0 });
}

// Le capteur de lumière est couvert : la valeur chute
acte1.push(
  { libelle: 'Lumière ambiante', topic: 'datamonstre/acte1/lumiere', valeur: 80, qos: 0 },
  { libelle: 'Capteur de lumière couvert', topic: 'datamonstre/acte1/lumiere', valeur: 5, qos: 0 },
);

// Acte 2 : la salle de visionnage (PIR). Le backend résout l'énigme quand la salle reste vide
// pendant DELAI_ABSENCE_S secondes (backend/src/game/config.js) : le dernier message envoyé,
// le scénario se termine donc avant la résolution, qui arrive ensuite côté backend.
// "pauseApresMs" remplace la pause par défaut du simulateur après l'étape.
const acte2 = [
  { libelle: 'Un joueur se place devant l\'écran', topic: 'datamonstre/acte2/presence', valeur: true, qos: 1 },
  { libelle: 'Le joueur s\'éloigne', topic: 'datamonstre/acte2/presence', valeur: false, qos: 1, pauseApresMs: 5000 },
  // Retour avant la fin du délai : le décompte de l'absence repart de zéro
  { libelle: 'Le joueur revient (le décompte repart de zéro)', topic: 'datamonstre/acte2/presence', valeur: true, qos: 1 },
  { libelle: 'Le joueur s\'éloigne pour de bon', topic: 'datamonstre/acte2/presence', valeur: false, qos: 1 },
];

// Acte 3 : la salle de brassage (panneau de câbles). Le plan de câblage du décor ne garde que le
// port 1 (backend/src/game/config.js, PORTS_ACTIFS) : les ports 2 à 4 sont à débrancher.
// Le backend confirme la configuration après DELAI_CONFIRMATION_S secondes sans changement : la
// résolution arrive donc après la dernière étape. Les 4 câbles sont branchés au début de l'acte.
const acte3 = [
  { libelle: 'Un joueur se trompe : il débranche le port 1 (encore actif)', topic: 'datamonstre/acte3/port/1', valeur: 'debranche', qos: 1 },
  { libelle: 'Il le rebranche', topic: 'datamonstre/acte3/port/1', valeur: 'branche', qos: 1 },
  { libelle: 'Port 2 débranché (ancien projet de test)', topic: 'datamonstre/acte3/port/2', valeur: 'debranche', qos: 1 },
  { libelle: 'Port 3 débranché (serveur de démonstration)', topic: 'datamonstre/acte3/port/3', valeur: 'debranche', qos: 1 },
  { libelle: 'Port 4 débranché (sauvegarde en double)', topic: 'datamonstre/acte3/port/4', valeur: 'debranche', qos: 1 },
];

// Acte 4 : le code d'arrêt. Le joueur saisit le code au joystick, la carte envoie le code complet
// en une fois. Le code juste est lu dans la configuration du backend (fragments des actes 1 à 3,
// dans l'ordre). Deux codes faux d'abord : la jauge monte à chacun (+3) et le LCD affiche
// "Code refuse" ; le dernier code désactive le monstre (victoire, DERNIER_ACTE: 4).
const acte4 = [
  { libelle: 'Code faux (fragments dans le désordre)', topic: 'datamonstre/acte4/code', valeur: [...codeAttendu()].reverse().join(''), qos: 1 },
  { libelle: 'Code faux (0000)', topic: 'datamonstre/acte4/code', valeur: '0'.repeat(codeAttendu().length), qos: 1 },
  { libelle: 'Bon code : le monstre est désactivé', topic: 'datamonstre/acte4/code', valeur: codeAttendu(), qos: 1 },
];

// Messages incorrects : le backend doit les ignorer sans planter
const invalide = [
  { libelle: 'JSON illisible', topic: 'datamonstre/acte1/bouton/1', brut: '{valeur: appui', qos: 1 },
  { libelle: 'Champ valeur absent', topic: 'datamonstre/acte1/bouton/1', brut: '{"etat":"appui"}', qos: 1 },
  { libelle: 'Valeur hors limites (slider à 150)', topic: 'datamonstre/acte1/slider', valeur: 150, qos: 0 },
  { libelle: 'Topic inconnu', topic: 'datamonstre/acte1/inconnu', valeur: 'appui', qos: 1 },
  // Si ce dernier message est bien traité, le backend a survécu aux précédents
  { libelle: 'Message valide (appui bouton 1)', topic: 'datamonstre/acte1/bouton/1', valeur: 'appui', qos: 1 },
];

module.exports = { acte1, acte2, acte3, acte4, invalide };
