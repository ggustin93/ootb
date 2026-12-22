/**
 * Quels builds lisent NocoDB. L'offre NocoDB compte les appels : seuls la production
 * et les builds lancés à la main sur un poste y ont droit.
 *
 * Usage : npm run test:utils
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { shouldFetchNocoDB } from '../nocodbBuild.js';

describe('shouldFetchNocoDB', () => {
  it('lit NocoDB pour la production Netlify et sur un poste local', () => {
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'production' }), true);
    assert.equal(shouldFetchNocoDB({}), true);
  });

  it('utilise les données du dépôt pour les builds de test', () => {
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'deploy-preview' }), false);
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'branch-deploy' }), false);
    assert.equal(shouldFetchNocoDB({ GITHUB_ACTIONS: 'true' }), false);
  });

  it('laisse NOCODB_FETCH forcer le choix', () => {
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'branch-deploy', NOCODB_FETCH: 'true' }), true);
    assert.equal(shouldFetchNocoDB({ NETLIFY: 'true', CONTEXT: 'production', NOCODB_FETCH: 'false' }), false);
  });
});
