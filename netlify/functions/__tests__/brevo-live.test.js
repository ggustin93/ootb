/**
 * Test de l'inscription à la newsletter avec le vrai Brevo, dans le compte de test.
 *
 * Lit BREVO_API_KEY et BREVO_LIST_ID dans .env.staging (jamais commité). NocoDB est simulé.
 * Refuse de démarrer si la liste n'est pas la liste de test, et retire toujours son contact.
 * Lancé à la main, hors CI : une panne de Brevo ne doit pas bloquer une fusion.
 *
 * Usage: npm run test:brevo
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import dotenv from 'dotenv';
import { caller } from './call-function.js';

const TEST_LIST_NAME = 'Liste_Test_OOTB';
const newEmail = () => `ootb-test-${randomUUID()}@pwablo.be`;

const { parsed: config = {} } = dotenv.config({ path: '.env.staging', quiet: true, processEnv: {} });
const listId = Number(config.BREVO_LIST_ID);

/**
 * Appels de préparation, de vérification et de nettoyage. Brevo peut refuser par intermittence une clé
 * tout juste réactivée : on réessaie ici, mais jamais l'appel fait par la fonction testée.
 */
async function brevo(path, method = 'GET', body) {
  let response;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) await wait(500);
    response = await fetch(`https://api.brevo.com/v3${path}`, {
      method,
      headers: { 'api-key': config.BREVO_API_KEY, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 401) break;
  }
  return response;
}

const contactPath = (email) => `/contacts/${encodeURIComponent(email)}`;

async function listsOf(email) {
  const response = await brevo(contactPath(email));
  assert.equal(
    response.status,
    200,
    `contact absent de Brevo (${response.status}) : clé refusée pendant l'inscription ?`
  );
  return (await response.json()).listIds;
}

const signUp = (email) => handler({ httpMethod: 'POST', body: JSON.stringify({ email, privacyAccepted: true }) });

// Faux NocoDB : aucune adresse connue, tout enregistrement accepté.
const nocodb = http.createServer((req, res) => {
  req.resume();
  res.setHeader('Content-Type', 'application/json');
  res.end(req.method === 'GET' ? '{"list":[],"pageInfo":{"totalRows":0}}' : '{"Id":1}');
});

let handler;

before(async () => {
  assert.ok(config.BREVO_API_KEY && listId, 'BREVO_API_KEY et BREVO_LIST_ID sont attendus dans .env.staging');
  const list = await brevo(`/contacts/lists/${listId}`);
  assert.equal(list.status, 200, `Brevo refuse la clé ou la liste (${list.status})`);
  assert.equal((await list.json()).name, TEST_LIST_NAME, 'Arrêt : ce n’est pas la liste de test');

  await new Promise((resolve) => nocodb.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, {
    NOCODB_BASE_URL: `http://127.0.0.1:${nocodb.address().port}`,
    NOCODB_API_TOKEN: 'jeton-de-test',
    BREVO_API_KEY: config.BREVO_API_KEY,
    BREVO_LIST_ID: config.BREVO_LIST_ID,
  });
  handler = caller((await import('../submit-newsletter.js')).default);
});

after(() => nocodb.close());

/** Donne une adresse de test, retirée de Brevo à la fin du test, réussi ou non. */
function testEmail(t) {
  const email = newEmail();
  t.after(async () => {
    const { status } = await brevo(contactPath(email), 'DELETE');
    assert.ok([204, 404].includes(status), `contact de test à retirer à la main (${status}) : ${email}`);
  });
  return email;
}

test('une nouvelle adresse arrive dans la liste', async (t) => {
  const email = testEmail(t);

  assert.equal((await signUp(email)).statusCode, 200);

  assert.deepEqual(await listsOf(email), [listId]);
});

test('un contact déjà connu de Brevo est ajouté à la liste', async (t) => {
  const email = testEmail(t);
  assert.equal((await brevo('/contacts', 'POST', { email })).status, 201);
  assert.deepEqual(await listsOf(email), []);

  assert.equal((await signUp(email)).statusCode, 200);

  assert.deepEqual(await listsOf(email), [listId]);
});
