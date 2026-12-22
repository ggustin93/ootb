/**
 * Contrôle quotidien des formulaires (scripts/check-forms.mjs), face à un faux site et un faux NocoDB.
 * Aucune donnée réelle, aucun accès réseau.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../../scripts/check-forms.mjs', import.meta.url));
const CONTROL_EMAIL = 'controle@example.org';

const NEWSLETTER = 'POST /api/submit-newsletter';
const CONTACT = 'GET /api/submit-contact';
const SHEET = 'GET /.netlify/functions/submit-pedagogical-sheet';
const CONTACT_TABLE = 'GET /api/v2/tables/mza30wqm38wsmib/records/count';
const SHEET_TABLE = 'GET /api/v2/tables/mur92i1x276ldbg/records/count';

const refused = [400, { success: false, message: 'Adresse incorrecte' }];
const healthy = {
  [NEWSLETTER]: (body) => (body.email ? [200, { success: true, message: 'Merci' }] : refused),
  [CONTACT]: () => [405, { success: false }],
  [SHEET]: () => [405, { success: false }],
  [CONTACT_TABLE]: () => [200, { count: 3 }],
  [SHEET_TABLE]: () => [200, { count: 3 }],
};

let routes;
let requests;
let server;

before(async () => {
  server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const name = `${req.method} ${req.url}`;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ name, body });
    const [status, answer] = routes[name]?.(body) ?? [404, {}];
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => server.close());
beforeEach(() => {
  routes = { ...healthy };
  requests = [];
});

/** Lance le contrôle comme le fait GitHub et rend son code de sortie et son journal. */
function runCheck(env = {}) {
  const url = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(process.execPath, [SCRIPT], {
    env: {
      SITE_URL: url,
      NOCODB_BASE_URL: url,
      NOCODB_API_TOKEN: 'jeton-de-test',
      FORMS_CHECK_EMAIL: CONTROL_EMAIL,
      RETRY_DELAY_MS: '10',
      ...env,
    },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })));
}

test('tout répond : le contrôle réussit, sans second essai', async () => {
  const { code, output } = await runCheck();
  assert.equal(code, 0, output);
  assert.equal(requests.length, 6);
});

for (const [name, broken, expected] of [
  ['la newsletter plante', { [NEWSLETTER]: () => [502, {}] }, /❌ Newsletter/],
  [
    'la newsletter perd son accès à NocoDB',
    { [NEWSLETTER]: (body) => (body.email ? [500, { success: false }] : refused) },
    /❌ Newsletter : la fonction accède à NocoDB/,
  ],
  ['le contact a disparu', { [CONTACT]: () => [404, {}] }, /❌ Contact : la fonction/],
  ['la table du contact refuse le jeton', { [CONTACT_TABLE]: () => [401, {}] }, /❌ Contact : la table/],
  ['les fiches ont disparu', { [SHEET]: () => [404, {}] }, /❌ Fiches : la fonction/],
  ['la table des fiches a disparu', { [SHEET_TABLE]: () => [404, {}] }, /❌ Fiches : la table/],
]) {
  test(`${name} : le contrôle échoue et dit lequel`, async () => {
    Object.assign(routes, broken);
    const { code, output } = await runCheck();
    assert.equal(code, 1, output);
    assert.match(output, expected);
  });
}

test('une panne passagère ne donne pas d’alerte, et seul le point en échec est réessayé', async () => {
  let calls = 0;
  routes[CONTACT] = () => (++calls === 1 ? [502, {}] : [405, {}]);
  const { code, output } = await runCheck();
  assert.equal(code, 0, output);
  assert.equal(requests.length, 7);
});

test('une panne durable reste sous la limite de 5 envois par minute à la newsletter', async () => {
  routes[NEWSLETTER] = () => [502, {}];
  assert.equal((await runCheck()).code, 1);
  assert.equal(requests.filter(({ name }) => name === NEWSLETTER).length, 4);
});

test('site injoignable : chaque point est signalé, sans arrêt brutal', async () => {
  const { code, output } = await runCheck({ SITE_URL: 'http://127.0.0.1:1' });
  assert.equal(code, 1);
  assert.match(output, /❌ Newsletter/);
  assert.match(output, /❌ Fiches : la fonction/);
  assert.match(output, /✅ Fiches : la table/);
});

for (const name of ['NOCODB_API_TOKEN', 'FORMS_CHECK_EMAIL']) {
  test(`sans ${name}, le contrôle échoue tout de suite et le nomme`, async () => {
    const { code, output } = await runCheck({ [name]: '' });
    assert.equal(code, 1);
    assert.match(output, new RegExp(name));
    assert.equal(requests.length, 0);
  });
}

test('le journal public ne contient ni adresse, ni jeton, ni réponse reçue', async () => {
  routes[NEWSLETTER] = (body) => [500, { success: false, message: `Panne pour ${body.email}` }];
  const { output } = await runCheck();
  for (const secret of [CONTROL_EMAIL, 'jeton-de-test', 'Panne pour']) assert.ok(!output.includes(secret), secret);
});
