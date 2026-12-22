/**
 * Contrôle hebdomadaire des tables NocoDB des formulaires (scripts/check-nocodb-tables.mjs),
 * face à un faux NocoDB. Aucune donnée réelle, aucun accès réseau.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../../scripts/check-nocodb-tables.mjs', import.meta.url));
const FUNCTIONS = new URL('../../../netlify/functions/', import.meta.url);

const TABLES = {
  Contact: { path: '/api/v1/db/data/noco/pn7128r4idyluf0/mza30wqm38wsmib', source: 'submit-contact.js' },
  Newsletter: { path: '/api/v1/db/data/noco/p41z6qweidro6nu/m6hnpjey4laav0z', source: 'submit-newsletter.js' },
  Fiches: { path: '/api/v1/db/data/noco/pzafxqd4lr77r0v/mur92i1x276ldbg', source: 'submit-pedagogical-sheet.js' },
};
const TOKEN = 'jeton-de-test';
const ROW = '{"list":[{"Id":1,"Email":"abonnee.secrete@example.org"}]}';
const healthy = { status: 200, body: ROW };
const capped = { status: 403, body: '{"error":"ERR_PLAN_LIMIT_EXCEEDED","message":"limit of 1000 API calls"}' };

let answer;
let requests;
let server;
let baseUrl;

before(async () => {
  server = http.createServer((req, res) => {
    requests.push({ url: req.url, token: req.headers['xc-token'] });
    const { status, body, headers } = answer(req);
    res.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  answer = () => healthy;
  requests = [];
});

/** Lance le contrôle comme le fait GitHub et rend son code de sortie et son journal. */
function runCheck(env = { NOCODB_API_TOKEN: TOKEN }) {
  const child = spawn(process.execPath, [SCRIPT], { env: { NOCODB_BASE_URL: baseUrl, ...env } });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })));
}

test('les trois tables répondent : une lecture par table, d’un seul numéro, avec le jeton', async () => {
  const { code, output } = await runCheck();
  assert.equal(code, 0, output);
  assert.deepEqual(
    requests.map((request) => request.url),
    Object.values(TABLES).map((table) => `${table.path}?fields=Id&limit=1`)
  );
  assert.ok(requests.every((request) => request.token === TOKEN));
});

test('les tables contrôlées sont celles où écrivent les formulaires', () => {
  for (const [name, { path, source }] of Object.entries(TABLES)) {
    const code = fs.readFileSync(new URL(source, FUNCTIONS), 'utf8');
    const [project, table] = path.split('/').slice(-2);
    assert.ok(code.includes(`'${project}'`) && code.includes(`'${table}'`), name);
  }
});

test('plafond d’appels atteint : le contrôle échoue et le dit', async () => {
  answer = () => capped;
  const { code, output } = await runCheck();
  assert.equal(code, 1, output);
  assert.equal(output.match(/plafond d'appels atteint/g).length, 3);
});

test('jeton refusé pour une table : elle seule est signalée', async () => {
  answer = (req) =>
    req.url.startsWith(TABLES.Newsletter.path) ? { status: 401, body: '{"msg":"Invalid token"}' } : healthy;
  const { code, output } = await runCheck();
  assert.equal(code, 1, output);
  assert.match(output, /❌ Newsletter \(401\)/);
  assert.equal(output.match(/❌/g).length, 1);
});

for (const [name, reply] of [
  ['une page HTML', { status: 200, body: '<h1>Connexion</h1>' }],
  ['une réponse sans liste', { status: 200, body: '{}' }],
]) {
  test(`${name} ne compte pas comme une table qui répond`, async () => {
    answer = () => reply;
    const { code, output } = await runCheck();
    assert.equal(code, 1, output);
  });
}

test('une redirection n’est pas suivie : le jeton ne part pas ailleurs', async () => {
  answer = (req) =>
    req.url.startsWith('/ailleurs') ? healthy : { status: 302, body: '', headers: { Location: '/ailleurs' } };
  const { code } = await runCheck();
  assert.equal(code, 1);
  assert.ok(requests.every((request) => !request.url.startsWith('/ailleurs')));
});

test('sans jeton : le contrôle échoue sans rien appeler', async () => {
  const { code, output } = await runCheck({});
  assert.equal(code, 1);
  assert.match(output, /NOCODB_API_TOKEN/);
  assert.equal(requests.length, 0);
});

test('le journal public ne reprend ni la réponse reçue ni le jeton', async () => {
  const { output: ok } = await runCheck();
  answer = () => ({ status: 422, body: '{"msg":"Valeur refusée : visiteuse@example.org"}' });
  const { output: refused } = await runCheck();
  assert.doesNotMatch(ok + refused, /example\.org|jeton-de-test/);
});
