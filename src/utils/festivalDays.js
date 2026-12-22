// NocoDB enregistre parfois le jour sous forme de numéro (0 = tous les jours)
const NOCODB_DAYS = { 1: 'Mercredi', 2: 'Jeudi', 3: 'Vendredi' };
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/**
 * Normalise le jour d'un événement venu de NocoDB (nombre, texte ou objet avec Title).
 * Sans jour précis (vide, « À définir », « Les trois jours »), c'est le premier jour du festival.
 * Un jour de la semaine hors festival est gardé tel quel : organizeEventsByDay l'écarte.
 */
export function normalizeDay(day, days) {
  const value = typeof day === 'object' ? day?.Title : day;
  const text = String(NOCODB_DAYS[value] || value || '').toLowerCase();
  const weekday = WEEKDAYS.find((name) => text.includes(name.toLowerCase()));
  if (weekday) return weekday;

  if (text && !/définir|trois jours/.test(text)) {
    console.warn(`⚠️ Jour non reconnu: "${text}", événement placé le ${days[0]}`);
  }
  return days[0];
}

// Organiser les événements par jour
export function organizeEventsByDay(events, days) {
  const eventsByDay = {};

  // Initialiser les jours
  for (const day of days) {
    eventsByDay[day] = [];
  }

  // Créer des ensembles pour suivre les IDs déjà ajoutés par jour
  const addedEventIdsByDay = {};
  for (const day of days) {
    addedEventIdsByDay[day] = new Set();
  }

  // Séparer les stands des autres événements
  const stands = events.filter((event) => event.type === 'Stands');
  const otherEvents = events.filter((event) => event.type !== 'Stands');

  // Fonction de comparaison pour le tri
  const compareEvents = (a, b) => {
    // Si un événement a une heure définie et l'autre non, celui avec l'heure définie passe en premier
    if (a.time !== 'À définir' && b.time === 'À définir') return -1;
    if (a.time === 'À définir' && b.time !== 'À définir') return 1;

    // Si les deux événements ont une heure définie et différente de "À définir"
    if (
      a.time !== 'À définir' &&
      b.time !== 'À définir' &&
      a.time !== 'Tous les jours' &&
      b.time !== 'Tous les jours'
    ) {
      return a.time.localeCompare(b.time);
    }

    // Si les deux sont "À définir", trier par type
    if (a.type === b.type) return 0;
    if (a.type === 'Conférences') return -1;
    if (b.type === 'Conférences') return 1;
    if (a.type === 'Ateliers') return -1;
    if (b.type === 'Ateliers') return 1;
    return 0;
  };

  // Ajouter les événements (hors stands) aux jours correspondants
  for (const event of otherEvents) {
    const normalizedDay = normalizeDay(event.day, days);

    if (!days.includes(normalizedDay)) {
      console.warn(
        `⚠️ Événement écarté: ${event.id} (${event.title}), prévu le ${normalizedDay}, hors des dates du festival`
      );
      continue;
    }

    if (addedEventIdsByDay[normalizedDay].has(event.id)) {
      console.warn(`⚠️ Doublon détecté et ignoré: ${event.id} (${event.title}) pour le jour ${normalizedDay}`);
      continue;
    }

    eventsByDay[normalizedDay].push({ ...event, day: normalizedDay });
    addedEventIdsByDay[normalizedDay].add(event.id);
  }

  // Ajouter une propriété shared aux stands pour indiquer qu'ils sont partagés entre les jours
  const standsWithSharedFlag = stands.map((stand) => ({
    ...stand,
    time: 'Tous les jours',
    shared: true, // Indicateur que l'événement est partagé entre les jours
  }));

  // Ajouter les stands seulement au premier jour
  // On les ajoutera aux autres jours dans l'interface via DayFilter.astro
  if (standsWithSharedFlag.length > 0) {
    eventsByDay[days[0]].push(...standsWithSharedFlag);
    console.log(`📊 ${standsWithSharedFlag.length} stands ajoutés uniquement au jour ${days[0]}`);
  }

  // Trier les événements de chaque jour
  for (const day of days) {
    eventsByDay[day].sort(compareEvents);
  }

  // Compter les événements par type et par jour pour le débogage
  const counts = {
    total: 0,
    stands: 0,
    ateliers: 0,
    conferences: 0,
    byDay: {},
  };

  // Initialiser les compteurs par jour
  for (const day of days) {
    counts.byDay[day] = {
      total: eventsByDay[day].length,
      stands: eventsByDay[day].filter((e) => e.type === 'Stands').length,
      ateliers: eventsByDay[day].filter((e) => e.type === 'Ateliers').length,
      conferences: eventsByDay[day].filter((e) => e.type === 'Conférences').length,
    };
  }

  // Compter les événements uniques
  const uniqueEvents = new Set();
  const uniqueStands = new Set();
  const uniqueAteliers = new Set();
  const uniqueConferences = new Set();

  Object.values(eventsByDay)
    .flat()
    .forEach((event) => {
      const eventKey = `${event.type}-${event.id}`;
      uniqueEvents.add(eventKey);

      if (event.type === 'Stands') {
        uniqueStands.add(event.id);
      } else if (event.type === 'Ateliers') {
        uniqueAteliers.add(event.id);
      } else if (event.type === 'Conférences') {
        uniqueConferences.add(event.id);
      }
    });

  counts.stands = uniqueStands.size;
  counts.ateliers = uniqueAteliers.size;
  counts.conferences = uniqueConferences.size;
  counts.total = counts.stands + counts.ateliers + counts.conferences;

  // Afficher les statistiques
  console.log('\n📊 Statistiques des événements :');
  console.log(`Total: ${counts.total} événements uniques`);
  console.log(`Stands: ${counts.stands}`);
  console.log(`Ateliers: ${counts.ateliers}`);
  console.log(`Conférences: ${counts.conferences}`);

  console.log('\nRépartition par jour:');
  for (const day of days) {
    console.log(
      `${day}: ${counts.byDay[day].total} événements (${counts.byDay[day].stands} stands, ${counts.byDay[day].ateliers} ateliers, ${counts.byDay[day].conferences} conférences)`
    );
  }

  return eventsByDay;
}
