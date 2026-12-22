/**
 * Tests des fonctions contact, newsletter et fiches en mode production (jeton présent),
 * face à un faux serveur NocoDB local. Aucune donnée réelle, aucun accès réseau.
 *
 * Vérifie que :
 * - un GET dit seulement si la table répond, sans lire ni renvoyer de donnée personnelle ;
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
import { caller } from './call-function.js';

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
let nocoDBFails = false;
let nocoDBRedirects = false;
const server = http.createServer((req, res) => {
  const request = { method: req.method, url: decodeURIComponent(req.url), body: '' };
  requests.push(request);
  req.on('data', (chunk) => (request.body += chunk));
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/contacts')) {
    // Faux Brevo : le contact existe déjà, puis il est déjà dans la liste.
    res.statusCode = 400;
    res.end(JSON.stringify({ code: 'duplicate_parameter', message: `Contact ${VISITOR_EMAIL} already in list` }));
    return;
  }
  if (nocoDBRedirects && !req.url.startsWith('/ailleurs')) {
    res.writeHead(302, { Location: '/ailleurs' }).end();
    return;
  }
  if (nocoDBFails) {
    // NocoDB peut citer dans son erreur la valeur qu'il refuse.
    res.statusCode = 422;
    res.end(JSON.stringify({ msg: `Valeur refusée : ${VISITOR_EMAIL}` }));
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
  const contactModule = await import('../submit-contact.js');
  const newsletterModule = await import('../submit-newsletter.js');
  const contact = caller(contactModule.default);
  const newsletter = caller(newsletterModule.default);

  // 1. Un GET sert au contrôle quotidien : il dit si la table répond, et rien d'autre
  const assertHealthCheck = async (name, call, tablePath) => {
    requests.length = 0;
    logs.length = 0;
    captureLogs();
    const up = await call();
    releaseLogs();
    assert(
      !logs.some((l) => l.includes(SECRET_ROW.Email) || l.includes(SECRET_ROW.Message)),
      `${name}, GET : aucune donnée dans les logs`
    );
    assert(up.statusCode === 200 && up.body === '{"success":true}', `${name}, GET → 200, sans donnée`);
    const [query] = requests;
    assert(
      requests.length === 1 && query.method === 'GET' && query.url.includes(tablePath),
      `${name}, GET : une seule lecture, dans sa table`
    );
    assert(
      /[?&]fields=Id(&|$)/.test(query.url) && query.url.includes('limit=1'),
      `${name}, GET : lit au plus un numéro`
    );

    nocoDBRedirects = true;
    requests.length = 0;
    captureLogs();
    const redirected = await call();
    releaseLogs();
    nocoDBRedirects = false;
    assert(
      redirected.statusCode === 503 && requests.length === 1,
      `${name}, redirection de NocoDB → 503, sans transmettre le jeton`
    );

    nocoDBFails = true;
    logs.length = 0;
    captureLogs();
    const down = await call();
    releaseLogs();
    nocoDBFails = false;
    assert(down.statusCode === 503 && down.body === '{"success":false}', `${name}, NocoDB en panne → 503, sans détail`);
    assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), `${name}, NocoDB en panne : aucune adresse dans les logs`);
  };
  releaseLogs();
  console.log('\n🧪 Contact, mode production');
  await assertHealthCheck('contact', () => contact({ httpMethod: 'GET' }), '/pn7128r4idyluf0/mza30wqm38wsmib');

  // 2. Contact : le message envoyé ne part pas dans les logs
  logs.length = 0;
  captureLogs();
  const contactPost = await contact({
    httpMethod: 'POST',
    body: JSON.stringify({
      name: 'Visiteuse',
      email: VISITOR_EMAIL,
      subject: 'Question',
      message: 'Texte confidentiel, merci',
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

  // 2c. Contact : un envoi hors règles reçoit 400, un message clair, et ne crée aucune ligne
  const postContact = async (fields) => {
    captureLogs();
    requests.length = 0;
    const res = await contact({
      httpMethod: 'POST',
      body: JSON.stringify({ email: VISITOR_EMAIL, subject: 'Question', message: 'Bonjour à tous', ...fields }),
    });
    releaseLogs();
    return { status: res.statusCode, body: JSON.parse(res.body), rows: requests.length };
  };
  const assertRefused = ({ status, body, rows }, expectedMessage, label) =>
    assert(
      status === 400 && body.success === false && expectedMessage.test(body.message) && rows === 0,
      `refusé sans ligne créée : ${label}`
    );
  assert((await postContact({})).status === 200, 'message de 3 mots accepté');
  assertRefused(await postContact({ message: '  Bonjour   merci ' }), /3 mots/, 'message de 2 mots');
  for (const email of [
    undefined,
    '',
    'visiteuse',
    'visiteuse@example',
    'a@example..com',
    'a,b@example.com',
    { a: 1 },
  ]) {
    assertRefused(await postContact({ email }), /adresse e-mail/, `adresse ${JSON.stringify(email)}`);
  }
  const longMessage = (length) => 'mot '.repeat(length / 4 - 1) + 'mots';
  assert((await postContact({ message: longMessage(5000) })).status === 200, 'message de 5 000 caractères accepté');
  assertRefused(await postContact({ message: longMessage(5004) }), /5 000 caractères/, 'message de 5 004 caractères');
  await postContact({ message: `un deux trois${' '.repeat(10_000)}` });
  assert(
    JSON.parse(requests[0].body).Message === 'un deux trois',
    'les espaces autour du message ne sont pas enregistrés'
  );
  assertRefused(await postContact({ subject: 'é'.repeat(10 * 1024) }), /trop volumineux/, 'requête de plus de 20 Ko');
  for (const body of ['Texte hors JSON', 'null', '[]', undefined]) {
    captureLogs();
    requests.length = 0;
    const res = await contact({ httpMethod: 'POST', body });
    releaseLogs();
    const answer = { status: res.statusCode, body: JSON.parse(res.body), rows: requests.length };
    assertRefused(answer, /vérifi/i, `corps ${body}`);
  }

  console.log('\n🧪 Newsletter, mode production');
  await assertHealthCheck('newsletter', () => newsletter({ httpMethod: 'GET' }), '/p41z6qweidro6nu/m6hnpjey4laav0z');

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

  // 6b. Newsletter : sans accord explicite sur la politique de confidentialité, rien n'est enregistré
  for (const privacyAccepted of [undefined, false, 'true']) {
    captureLogs();
    requests.length = 0;
    const res = await newsletter({
      httpMethod: 'POST',
      body: JSON.stringify({ email: VISITOR_EMAIL, privacyAccepted }),
    });
    releaseLogs();
    assertRefused(
      { status: res.statusCode, body: JSON.parse(res.body), rows: requests.length },
      /politique de confidentialité/,
      `accord ${JSON.stringify(privacyAccepted)}`
    );
  }

  // 6c. Newsletter : une requête sans contenu et une adresse incorrecte reçoivent un message juste
  for (const body of ['null', JSON.stringify({ email: 'a&b@example.com', privacyAccepted: true })]) {
    captureLogs();
    requests.length = 0;
    const res = await newsletter({ httpMethod: 'POST', body });
    releaseLogs();
    assertRefused({ status: res.statusCode, body: JSON.parse(res.body), rows: requests.length }, /incorrecte/, body);
  }

  // 6d. Contact et newsletter : un refus de NocoDB ne laisse sortir ni détail ni donnée personnelle
  nocoDBFails = true;
  for (const [name, call] of [
    [
      'contact',
      () =>
        contact({ httpMethod: 'POST', body: JSON.stringify({ email: VISITOR_EMAIL, message: 'Un message inventé' }) }),
    ],
    ['newsletter', () => postNews(VISITOR_EMAIL)],
  ]) {
    logs.length = 0;
    captureLogs();
    const res = await call();
    releaseLogs();
    assert(res.statusCode === 500, `${name}, NocoDB refuse → 500`);
    assert(Object.keys(JSON.parse(res.body)).sort().join() === 'message,success', `${name} : seulement un message`);
    assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), `${name} : l'e-mail n'est pas dans les logs`);
  }
  nocoDBFails = false;

  // 7. Newsletter : l'inscription part vers Brevo, sans adresse dans les logs même si Brevo refuse
  process.env.BREVO_API_KEY = 'cle-de-test';
  process.env.BREVO_LIST_ID = '3';
  SibApiV3Sdk.ApiClient.instance.basePath = process.env.NOCODB_BASE_URL;
  captureLogs();
  const newsletterWithBrevo = caller((await import('../submit-newsletter.js?brevo')).default);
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
  const newsletterWithoutList = caller((await import('../submit-newsletter.js?sans-liste')).default);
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

  // 8. Fiches : une erreur ne donne au visiteur qu'un message, et aucune donnée personnelle aux logs
  console.log('\n🧪 Fiches pédagogiques, mode production');
  captureLogs();
  const { handler: sheet } = await import('../submit-pedagogical-sheet.js');
  const postSheet = async (body, method = 'POST') => {
    logs.length = 0;
    captureLogs();
    const res = await sheet({ httpMethod: method, headers: { 'content-type': 'application/json' }, body });
    releaseLogs();
    return res;
  };
  const validSheet = JSON.stringify({
    Title: 'Une fiche inventée',
    Description: 'Une activité inventée pour tester le formulaire du site.',
    Objectifs: 'Tester le formulaire du site',
    Competences: 'Écrire des tests',
    Destinataire: 'Professeurs',
    prenom: 'Visiteuse',
    nom: 'Exemple',
    ecole: 'École inventée',
    email: VISITOR_EMAIL,
  });
  assert((await postSheet(validSheet)).statusCode === 200, 'fiche valide → 200');
  nocoDBFails = true;
  const sheetFailure = await postSheet(validSheet);
  nocoDBFails = false;
  assert(sheetFailure.statusCode === 500, 'NocoDB refuse → 500');
  assert(!logs.some((l) => l.includes(VISITOR_EMAIL)), "NocoDB refuse : l'e-mail n'est pas dans les logs");
  const onlyMessage = (res) => Object.keys(JSON.parse(res.body)).sort().join() === 'message,success';
  assert(onlyMessage(sheetFailure), 'NocoDB refuse : la réponse ne contient que le message');
  assert(onlyMessage(await postSheet('{illisible')), 'requête illisible : la réponse ne contient que le message');
  assert(onlyMessage(await postSheet(undefined, 'PUT')), 'PUT : la réponse ne contient que le message');
  await assertHealthCheck('fiches', () => sheet({ httpMethod: 'GET' }), '/base-des-fiches/mur92i1x276ldbg');

  // 8b. Sans jeton NocoDB : un envoi non enregistré n'est jamais confirmé, sauf en développement local
  console.log('\n🧪 Sans jeton NocoDB');
  delete process.env.NOCODB_API_TOKEN;
  const assertOnlySimulatedLocally = async (name, call) => {
    for (const [context, status] of [
      [undefined, 500],
      ['production', 500],
      ['branch-deploy', 500],
      ['dev', 200],
    ]) {
      if (context === undefined) delete process.env.CONTEXT;
      else process.env.CONTEXT = context;
      captureLogs();
      const res = await call();
      releaseLogs();
      const { success, message } = JSON.parse(res.body);
      assert(
        res.statusCode === status && success === (status === 200) && message.length > 0,
        `${name}, contexte ${context ?? 'inconnu'} → ${status}`
      );
    }
    delete process.env.CONTEXT;
  };
  captureLogs();
  const contactWithoutToken = caller((await import('../submit-contact.js?sans-jeton')).default);
  releaseLogs();
  await assertOnlySimulatedLocally('contact', () =>
    contactWithoutToken({
      httpMethod: 'POST',
      body: JSON.stringify({ email: VISITOR_EMAIL, message: 'Un message inventé' }),
    })
  );

  captureLogs();
  const newsletterWithoutToken = caller((await import('../submit-newsletter.js?sans-jeton')).default);
  releaseLogs();
  await assertOnlySimulatedLocally('newsletter', () =>
    newsletterWithoutToken({
      httpMethod: 'POST',
      body: JSON.stringify({ email: VISITOR_EMAIL, privacyAccepted: true }),
    })
  );

  const { handler: sheetWithoutToken } = await import('../submit-pedagogical-sheet.js?sans-jeton');
  for (const [name, call] of Object.entries({
    contact: contactWithoutToken,
    newsletter: newsletterWithoutToken,
    fiches: sheetWithoutToken,
  })) {
    captureLogs();
    const res = await call({ httpMethod: 'GET' });
    releaseLogs();
    assert(res.statusCode === 503, `${name}, GET sans jeton → 503`);
  }
  await assertOnlySimulatedLocally('fiches', () =>
    sheetWithoutToken({ httpMethod: 'POST', headers: { 'content-type': 'application/json' }, body: validSheet })
  );

  // 9. Newsletter : se charge une fois empaquetée en CommonJS, comme sur Netlify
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
  assert(typeof bundled?.default === 'function', 'expose sa fonction');

  // 10. Limite d'envois : Netlify l'applique, et l'ignore sans erreur si la fonction exporte `handler`
  console.log("\n🧪 Limite d'envois");
  for (const [name, module] of [
    ['submit-contact', contactModule],
    ['submit-newsletter', newsletterModule],
  ]) {
    assert(!('handler' in module), `${name} : format qui accepte une limite`);
    assert(module.config?.path === `/api/${name}`, `${name} : adresse publique déclarée`);
    const { windowLimit, windowSize, aggregateBy = [] } = module.config?.rateLimit ?? {};
    assert(windowLimit === 5 && windowSize === 60 && aggregateBy.includes('ip'), `${name} : 5 envois par minute`);
  }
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
