/**
 * Tests des fonctions contact et newsletter en mode production (jeton présent),
 * face à un faux serveur NocoDB local. Aucune donnée réelle, aucun accès réseau.
 *
 * Vérifie que :
 * - un GET ne lit rien dans NocoDB et ne renvoie aucune donnée ;
 * - la requête ne choisit ni la base ni la table visées ;
 * - les données personnelles ne sont pas écrites dans les logs ;
 * - la fonction newsletter se charge une fois empaquetée comme sur Netlify.
 *
 * Usage: node netlify/functions/__tests__/production-mode.test.js
 */

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import SibApiV3Sdk from 'sib-api-v3-sdk';

const here = path.dirname(fileURLToPath(import.meta.url));

// Ligne que le faux NocoDB renvoie à toute lecture : elle ne doit jamais sortir.
const SECRET_ROW = {
  Id: 1,
  Email: 'abonnee.secrete@example.org',
  Auteur: 'abonnee.secrete@example.org',
  Message: 'Message privé',
};
const VISITOR_EMAIL = 'visiteuse@example.org';
const SUBSCRIBED_EMAIL = 'deja.inscrite@example.org';

let passed = 0;
let failed = 0;
function assert(condition, label) {
  if (condition) {
    passed++;
    process.stdout.write(`  ✅ ${label}\n`);
  } else {
    failed++;
    process.stdout.write(`  ❌ ${label}\n`);
  }
}

// Faux NocoDB : note chaque requête reçue.
const requests = [];
const server = http.createServer((req, res) => {
  requests.push({ method: req.method, url: decodeURIComponent(req.url) });
  req.resume();
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/contacts')) {
    // Faux Brevo : le contact existe déjà, puis il est déjà dans la liste.
    res.statusCode = 400;
    res.end(JSON.stringify({ code: 'duplicate_parameter', message: `Contact ${VISITOR_EMAIL} already in list` }));
    return;
  }
  if (req.method === 'GET') {
    // Une recherche par e-mail ne trouve rien : le visiteur est un nouvel abonné.
    // Une recherche exacte ne trouve que l'abonnée déjà inscrite. Un filtre élargi
    // (~or, like) renvoie la ligne d'une autre personne, comme le ferait NocoDB.
    const where = decodeURIComponent(req.url);
    let list = [SECRET_ROW];
    if (where.includes('(Email,eq,')) {
      list = [];
      if (where.includes(`(Email,eq,${SUBSCRIBED_EMAIL})`)) list = [{ Id: 7, Email: SUBSCRIBED_EMAIL }];
      if (/~or|like/.test(where)) list = [SECRET_ROW];
    }
    res.end(JSON.stringify({ list, pageInfo: { totalRows: list.length } }));
  } else {
    res.end(JSON.stringify({ Id: 2 }));
  }
});

// Capture des logs écrits par les fonctions.
const logs = [];
const original = { log: console.log, error: console.error, warn: console.warn };
function captureLogs() {
  for (const level of Object.keys(original)) {
    console[level] = (...args) =>
      logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) || String(a))).join(' '));
  }
}
function releaseLogs() {
  Object.assign(console, original);
}

async function run() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.NOCODB_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.NOCODB_API_TOKEN = 'jeton-de-test';
  delete process.env.BREVO_API_KEY;
  // Variable partagée avec la fonction des fiches : la newsletter ne doit pas la suivre.
  process.env.NOCODB_PROJECT_ID = 'base-des-fiches';

  captureLogs();
  const { handler: contact } = await import('../submit-contact.js');
  const { handler: newsletter } = await import('../submit-newsletter.js');

  // 1. Contact : un GET ne lit rien
  requests.length = 0;
  const contactGet = await contact({ httpMethod: 'GET' });
  releaseLogs();
  console.log('\n🧪 Contact, mode production');
  assert(contactGet.statusCode === 405, 'GET → 405');
  assert(requests.length === 0, 'GET ne lit rien dans NocoDB');
  assert(!contactGet.body.includes(SECRET_ROW.Auteur), 'GET ne renvoie aucune ligne');

  // 2. Contact : le message envoyé ne part pas dans les logs
  logs.length = 0;
  captureLogs();
  const contactPost = await contact({
    httpMethod: 'POST',
    body: JSON.stringify({
      name: 'Visiteuse',
      email: VISITOR_EMAIL,
      subject: 'Question',
      message: 'Texte confidentiel',
    }),
  });
  releaseLogs();
  assert(contactPost.statusCode === 200, 'POST → 200');
  assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), "POST : l'e-mail n'est pas dans les logs");
  assert(!logs.some((l) => l.includes('Texte confidentiel')), "POST : le message n'est pas dans les logs");

  // 2b. Contact : une requête illisible ne renvoie ni ne logue de détail interne
  logs.length = 0;
  captureLogs();
  const contactBad = await contact({ httpMethod: 'POST', body: 'Texte confidentiel hors JSON' });
  releaseLogs();
  assert(!('error' in JSON.parse(contactBad.body)), 'erreur : pas de détail interne dans la réponse');
  assert(!logs.some((l) => l.includes('confidentiel')), "erreur : le contenu reçu n'est pas dans les logs");

  // 3. Newsletter : un GET ne lit rien, même avec ?records=true
  requests.length = 0;
  captureLogs();
  const newsGet = await newsletter({
    httpMethod: 'GET',
    rawUrl: 'https://example.com/api/submit-newsletter?records=true',
  });
  releaseLogs();
  console.log('\n🧪 Newsletter, mode production');
  assert(newsGet.statusCode === 405, 'GET ?records=true → 405');
  assert(requests.length === 0, 'GET ne lit rien dans NocoDB');
  assert(!newsGet.body.includes(SECRET_ROW.Email), 'GET ne renvoie aucun abonné');

  // 4. Newsletter : la requête ne choisit ni la base ni la table
  requests.length = 0;
  logs.length = 0;
  captureLogs();
  const newsPost = await newsletter({
    httpMethod: 'POST',
    body: JSON.stringify({
      email: VISITOR_EMAIL,
      privacyAccepted: true,
      nocodb_org_id: 'autre-org',
      nocodb_project_id: 'autre-base',
      nocodb_table_id: 'autre-table',
    }),
  });
  releaseLogs();
  assert(newsPost.statusCode === 200, 'POST → 200');
  assert(requests.length > 0, 'POST écrit dans NocoDB');
  assert(
    !requests.some((r) => /autre-(org|base|table)/.test(r.url)),
    'POST ignore la base et la table fournies par la requête'
  );
  assert(
    requests.every((r) => r.url.includes('/p41z6qweidro6nu/m6hnpjey4laav0z')),
    'POST écrit dans la table des abonnés, quelle que soit la base des fiches'
  );
  assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), "POST : l'e-mail n'est pas dans les logs");

  // 5. Newsletter : la réponse ne dit pas si une adresse est déjà inscrite
  const postNews = (email) =>
    newsletter({ httpMethod: 'POST', body: JSON.stringify({ email, privacyAccepted: true }) });
  captureLogs();
  requests.length = 0;
  const known = await postNews(SUBSCRIBED_EMAIL);
  const knownWrites = requests.filter((r) => r.method !== 'GET').map((r) => r.method);
  releaseLogs();
  assert(knownWrites.length === 0, 'adresse déjà inscrite : ni doublon, ni modification de la ligne existante');
  assert(known.statusCode === newsPost.statusCode, 'même code de réponse, adresse nouvelle ou déjà inscrite');
  assert(known.body === newsPost.body, 'même corps de réponse, adresse nouvelle ou déjà inscrite');
  assert(!newsPost.body.includes(VISITOR_EMAIL), "la réponse ne répète pas l'adresse");

  // 6. Newsletter : une adresse ne peut pas modifier le filtre NocoDB
  for (const forged of ['x@y.z)~or(Email,like,%25', 'a@b.c,d', 'a(b@c.de', 'a~b@c.de']) {
    captureLogs();
    requests.length = 0;
    const res = await postNews(forged);
    releaseLogs();
    assert(res.statusCode === 400 && requests.length === 0, `adresse refusée sans appel à NocoDB : ${forged}`);
  }
  for (const valid of ['prenom.nom+liste@ecole-ixelles.be', "o'neil_99@sub.example.org"]) {
    captureLogs();
    const res = await postNews(valid);
    releaseLogs();
    assert(res.statusCode === 200, `adresse valide acceptée : ${valid}`);
  }

  // 7. Newsletter : l'inscription part vers Brevo, sans adresse dans les logs même si Brevo refuse
  process.env.BREVO_API_KEY = 'cle-de-test';
  process.env.BREVO_LIST_ID = '3';
  SibApiV3Sdk.ApiClient.instance.basePath = process.env.NOCODB_BASE_URL;
  captureLogs();
  const { handler: newsletterWithBrevo } = await import('../submit-newsletter.js?brevo');
  requests.length = 0;
  logs.length = 0;
  const brevoPost = await newsletterWithBrevo({
    httpMethod: 'POST',
    body: JSON.stringify({ email: VISITOR_EMAIL, privacyAccepted: true }),
  });
  releaseLogs();
  delete process.env.BREVO_API_KEY;
  const brevoCalls = requests.filter((r) => r.url.startsWith('/contacts')).map((r) => r.url);
  assert(brevoPost.statusCode === 200, 'POST avec Brevo → 200');
  assert(brevoCalls.includes('/contacts'), 'le contact est envoyé à Brevo');
  assert(
    brevoCalls.some((u) => u.endsWith('/contacts/add')),
    'puis ajouté à la liste si Brevo le connaît déjà'
  );
  assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), "refus de Brevo : l'e-mail n'est pas dans les logs");

  // Sans numéro de liste, rien ne part vers une liste choisie au hasard
  process.env.BREVO_API_KEY = 'cle-de-test';
  delete process.env.BREVO_LIST_ID;
  captureLogs();
  const { handler: newsletterWithoutList } = await import('../submit-newsletter.js?sans-liste');
  requests.length = 0;
  logs.length = 0;
  const withoutListPost = await newsletterWithoutList({
    httpMethod: 'POST',
    body: JSON.stringify({ email: VISITOR_EMAIL, privacyAccepted: true }),
  });
  releaseLogs();
  delete process.env.BREVO_API_KEY;
  assert(withoutListPost.statusCode === 200, 'sans BREVO_LIST_ID : inscription enregistrée → 200');
  assert(!requests.some((r) => r.url.startsWith('/contacts')), 'sans BREVO_LIST_ID : rien ne part vers Brevo');
  assert(
    logs.some((l) => l.includes('BREVO_LIST_ID manquant')),
    'sans BREVO_LIST_ID : le journal le signale'
  );

  // 8. Newsletter : se charge une fois empaquetée en CommonJS, comme sur Netlify
  console.log('\n🧪 Newsletter, empaquetée comme sur Netlify');
  const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ootb-fn-'));
  const outfile = path.join(bundleDir, 'submit-newsletter.cjs');
  await build({
    entryPoints: [path.join(here, '../submit-newsletter.js')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
  });
  let bundled = null;
  let loadError = null;
  captureLogs();
  try {
    bundled = createRequire(import.meta.url)(outfile);
  } catch (error) {
    loadError = error;
  }
  releaseLogs();
  assert(loadError === null, `se charge sans erreur${loadError ? ` (${loadError.message.slice(0, 60)})` : ''}`);
  fs.rmSync(bundleDir, { recursive: true, force: true });
  assert(typeof bundled?.handler === 'function', 'expose son handler');
}

const timeout = setTimeout(() => {
  releaseLogs();
  console.error('\n🛑 TIMEOUT');
  process.exit(2);
}, 30_000);

run()
  .catch((error) => {
    releaseLogs();
    console.error('\n🛑 Erreur inattendue:', error);
    failed++;
  })
  .finally(() => {
    clearTimeout(timeout);
    server.close();
    console.log(`\n  Résultat: ${passed} passés, ${failed} échoués\n`);
    process.exit(failed > 0 ? 1 : 0);
  });
