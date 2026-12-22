/**
 * Répartition des événements par jour. Les jours viennent des dates saisies dans l'admin :
 * leur nombre et leur nom changent d'une édition à l'autre.
 *
 * Usage : npm run test:utils
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeDay, organizeEventsByDay } from '../festivalDays.js';

const EDITION_2026 = ['Mercredi', 'Jeudi', 'Vendredi'];
const EDITION_2027 = ['Jeudi', 'Vendredi'];

const events = [
  { id: 'conference-1', type: 'Conférences', day: 'Mercredi', time: '10:00' },
  { id: 'conference-2', type: 'Conférences', day: 'Jeudi', time: '10:00' },
  { id: 'atelier-1', type: 'Ateliers', day: 'Vendredi', time: '10:00' },
  { id: 'stand-1', type: 'Stands', day: 'Mercredi', time: 'À définir' },
];

const idsByDay = (days) =>
  Object.fromEntries(
    Object.entries(organizeEventsByDay(events, days)).map(([day, list]) => [day, list.map((e) => e.id)])
  );

describe('organizeEventsByDay', () => {
  it('range les stands au premier jour d’un festival de trois jours', () => {
    assert.deepEqual(idsByDay(EDITION_2026), {
      Mercredi: ['conference-1', 'stand-1'],
      Jeudi: ['conference-2'],
      Vendredi: ['atelier-1'],
    });
  });

  it('accepte un festival sans mercredi et écarte les événements de ce jour', () => {
    assert.deepEqual(idsByDay(EDITION_2027), {
      Jeudi: ['conference-2', 'stand-1'],
      Vendredi: ['atelier-1'],
    });
  });
});

describe('normalizeDay', () => {
  it('place au premier jour un événement sans jour précis', () => {
    for (const day of [null, 0, 'À définir', 'Les trois jours', { Title: 'À définir' }]) {
      assert.equal(normalizeDay(day, EDITION_2027), 'Jeudi');
      assert.equal(normalizeDay(day, EDITION_2026), 'Mercredi');
    }
  });

  it('ne déplace pas un événement prévu un jour hors festival', () => {
    for (const day of ['Mercredi', 1, { Title: 'Mercredi' }]) {
      assert.equal(normalizeDay(day, EDITION_2027), 'Mercredi');
    }
  });

  it('reconnaît un jour malgré la casse, les espaces ou une date ajoutée', () => {
    for (const day of ['mercredi', 'Mercredi ', 'Mercredi 30 septembre']) {
      assert.equal(normalizeDay(day, EDITION_2027), 'Mercredi');
    }
    assert.equal(normalizeDay('vendredi', EDITION_2027), 'Vendredi');
  });

  it('signale un jour illisible, mais pas un jour à définir', (t) => {
    const warn = t.mock.method(console, 'warn', () => {});

    assert.equal(normalizeDay('A définir', EDITION_2027), 'Jeudi');
    assert.equal(warn.mock.callCount(), 0);

    assert.equal(normalizeDay('Merdredi', EDITION_2027), 'Jeudi');
    assert.equal(warn.mock.callCount(), 1);
  });
});
