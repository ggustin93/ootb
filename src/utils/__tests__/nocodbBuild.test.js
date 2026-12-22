/**
 * Quels builds lisent NocoDB, et quelles erreurs de NocoDB laissent le build continuer.
 * L'offre NocoDB compte les appels : seule la mise en ligne y a droit, sauf demande explicite.
 *
 * Usage : npm run test:utils
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { isNocoDBOutage, shouldFetchNocoDB } from '../nocodbBuild.js';

describe('shouldFetchNocoDB', () => {
  it('lit NocoDB pour la production Netlify', () => {
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'production' }), true);
  });

  it('utilise les données du dépôt pour les builds de test et sur un poste local', () => {
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'deploy-preview' }), false);
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'branch-deploy' }), false);
    assert.equal(shouldFetchNocoDB({ GITHUB_ACTIONS: 'true' }), false);
    assert.equal(shouldFetchNocoDB({}), false);
  });

  it('laisse NOCODB_FETCH forcer le choix', () => {
    assert.equal(shouldFetchNocoDB({ NOCODB_FETCH: 'true' }), true);
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'branch-deploy', NOCODB_FETCH: 'true' }), true);
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'production', NOCODB_FETCH: 'false' }), false);
  });
});

describe('isNocoDBOutage', () => {
  const refused = (status, data = {}) => ({ isAxiosError: true, response: { status, data } });

  it('reconnaît le plafond d’appels, une limite de débit, une panne du serveur et du réseau', () => {
    assert.equal(isNocoDBOutage(refused(403, { error: 'ERR_PLAN_LIMIT_EXCEEDED' })), true);
    assert.equal(isNocoDBOutage(refused(429)), true);
    assert.equal(isNocoDBOutage(refused(503)), true);
    assert.equal(isNocoDBOutage({ isAxiosError: true, code: 'ETIMEDOUT' }), true);
  });

  it('reconnaît une connexion impossible, dont axios garde la cause', () => {
    const unreachable = { isAxiosError: true, code: 'ECONNREFUSED', cause: new Error('connect ECONNREFUSED') };
    assert.equal(isNocoDBOutage(unreachable), true);
    assert.equal(isNocoDBOutage(new Error('Erreur API NocoDB pour stands page 1', { cause: unreachable })), true);
  });

  it('reconnaît un refus qui ne vient pas de NocoDB, comme la page d’un pare-feu', () => {
    assert.equal(isNocoDBOutage(refused(403, '<html>Access denied</html>')), true);
  });

  it('refuse un jeton rejeté, un accès interdit et une table introuvable', () => {
    assert.equal(isNocoDBOutage(refused(401)), false);
    assert.equal(isNocoDBOutage(refused(403, { error: 'ERR_FORBIDDEN' })), false);
    assert.equal(isNocoDBOutage(refused(404)), false);
  });

  it('refuse une erreur qui ne vient pas de NocoDB', () => {
    assert.equal(isNocoDBOutage(new TypeError('list is not iterable')), false);
    assert.equal(isNocoDBOutage(new Error('Réponse NocoDB invalide (list absente).')), false);
  });

  it('lit l’erreur d’origine quand elle a été reformulée', () => {
    const wrapped = new Error('Erreur API NocoDB pour stands page 1', { cause: refused(503) });
    assert.equal(isNocoDBOutage(wrapped), true);
    assert.equal(isNocoDBOutage(new Error('Erreur API NocoDB', { cause: refused(401) })), false);
  });
});
