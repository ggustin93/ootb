/**
 * Contrôle quotidien des formulaires (scripts/check-forms.mjs), face à un faux site.
 * Aucune donnée réelle, aucun accès réseau.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../../scripts/check-forms.mjs', import.meta.url));

const CONTACT = 'GET /api/submit-contact';
const NEWSLETTER = 'GET /api/submit-newsletter';
const SHEET = 'GET /.netlify/functions/submit-pedagogical-sheet';

const healthy = { status: 200, body: '{"success":true}' };
const down = { status: 503, body: '{"success":false}' };

let routes;
let requests;
let server;
let siteUrl;

before(async () => {
  server = http.createServer((req, res) => {
    const name = `${req.method} ${req.url}`;
    requests.push(name);
    const answers = routes[name] ?? [{ status: 404, body: '' }];
    const { status, body, headers } = answers.length > 1 ? answers.shift() : answers[0];
    res.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  siteUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  routes = { [CONTACT]: [healthy], [NEWSLETTER]: [healthy], [SHEET]: [healthy] };
  requests = [];
});

/** Lance le contrôle comme le fait GitHub et rend son code de sortie et son journal. */
function runCheck(url = siteUrl) {
  const child = spawn(process.execPath, [SCRIPT], { env: { SITE_URL: url, RETRY_DELAY_MS: '10' } });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })));
}

test('les trois formulaires répondent : le contrôle réussit, sans second essai', async () => {
  const { code, output } = await runCheck();
  assert.equal(code, 0, output);
  assert.deepEqual(requests, [CONTACT, NEWSLETTER, SHEET]);
});

for (const [route, label] of [
  [CONTACT, 'Contact'],
  [NEWSLETTER, 'Newsletter'],
  [SHEET, 'Fiches'],
]) {
  test(`${label} n'atteint pas NocoDB : le contrôle échoue et le nomme`, async () => {
    routes[route] = [down];
    const { code, output } = await runCheck();
    assert.equal(code, 1, output);
    assert.match(output, new RegExp(`❌ ${label}`));
    assert.equal(output.match(/❌/g).length, 2, 'seul ce formulaire est signalé, aux deux essais');
  });
}

for (const [name, answer] of [
  ['une page HTML', { status: 200, body: '<h1>Connexion</h1>' }],
  ['une redirection', { status: 302, body: '', headers: { Location: '/api/submit-newsletter' } }],
  ['un succès non confirmé', { status: 200, body: '{}' }],
  ['un corps nul', { status: 200, body: 'null' }],
]) {
  test(`${name} ne compte pas comme un formulaire qui marche`, async () => {
    routes[CONTACT] = [answer];
    const { code, output } = await runCheck();
    assert.equal(code, 1, output);
    assert.match(output, /❌ Contact/);
  });
}

test('une panne passagère ne donne pas d’alerte, et seul le point en échec est réessayé', async () => {
  routes[CONTACT] = [down, healthy];
  const { code, output } = await runCheck();
  assert.equal(code, 0, output);
  assert.deepEqual(requests, [CONTACT, NEWSLETTER, SHEET, CONTACT]);
});

test('site injoignable : chaque formulaire est signalé, sans arrêt brutal', async () => {
  const { code, output } = await runCheck('http://127.0.0.1:1');
  assert.equal(code, 1);
  for (const label of ['Contact', 'Newsletter', 'Fiches']) assert.match(output, new RegExp(`❌ ${label}`));
});

test('le journal public ne reprend pas la réponse reçue', async () => {
  routes[CONTACT] = [{ status: 500, body: '{"message":"Panne pour visiteuse@example.org"}' }];
  const { output } = await runCheck();
  assert.ok(!output.includes('visiteuse'), output);
});
