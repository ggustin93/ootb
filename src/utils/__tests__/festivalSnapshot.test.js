/**
 * La copie du programme enregistrée dans le dépôt est publiée telle quelle par les builds
 * de test, et par la production quand NocoDB ne répond pas. Le dépôt est public :
 * elle ne contient que des événements publiés.
 *
 * Après `npm run build:events` sur un poste, le fichier local peut contenir des
 * événements à valider : ne pas le commiter.
 *
 * Usage : npm run test:utils
 */

import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import assert from 'node:assert/strict';

const eventsByDay = JSON.parse(readFileSync(new URL('../../content/festival/events.json', import.meta.url), 'utf8'));

it('la copie du programme ne contient que des événements publiés', () => {
  const unpublished = Object.values(eventsByDay)
    .flat()
    .filter((event) => event.status !== 'Publié')
    .map((event) => event.id);

  assert.deepEqual(unpublished, []);
});
