/**
 * Contrôle quotidien des formulaires (.github/workflows/forms-check.yml).
 *
 * N'écrit rien : requêtes refusées d'office, adresse de contrôle déjà inscrite, nombre de lignes des tables.
 * Le journal est public : il ne contient ni l'adresse, ni les réponses reçues.
 */
import { setTimeout } from 'node:timers/promises';

const { NOCODB_API_TOKEN, FORMS_CHECK_EMAIL } = process.env;
for (const [name, value] of Object.entries({ NOCODB_API_TOKEN, FORMS_CHECK_EMAIL })) {
  if (!value) {
    console.error(`❌ Réglage manquant : ${name}`);
    process.exit(1);
  }
}

const SITE_URL = process.env.SITE_URL || 'https://outofthebooks.com';
const NOCODB_BASE_URL = process.env.NOCODB_BASE_URL || 'https://app.nocodb.com';
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS || 60_000);

const request = (url, options) => fetch(url, { signal: AbortSignal.timeout(20_000), ...options });

const signUp = (body) =>
  request(`${SITE_URL}/api/submit-newsletter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const countRows = (tableId) =>
  request(`${NOCODB_BASE_URL}/api/v2/tables/${tableId}/records/count`, { headers: { 'xc-token': NOCODB_API_TOKEN } });

const checks = [
  { name: 'Newsletter : la fonction refuse une requête vide', run: () => signUp({}), status: 400 },
  {
    name: 'Newsletter : la fonction accède à NocoDB (adresse déjà inscrite)',
    run: () => signUp({ email: FORMS_CHECK_EMAIL, privacyAccepted: true }),
    status: 200,
  },
  { name: 'Contact : la fonction répond', run: () => request(`${SITE_URL}/api/submit-contact`), status: 405 },
  { name: 'Contact : la table NocoDB répond', run: () => countRows('mza30wqm38wsmib'), status: 200 },
  {
    name: 'Fiches : la fonction répond',
    run: () => request(`${SITE_URL}/.netlify/functions/submit-pedagogical-sheet`),
    status: 405,
  },
  { name: 'Fiches : la table NocoDB répond', run: () => countRows('mur92i1x276ldbg'), status: 200 },
];

async function passes({ name, run, status }) {
  // Seulement le type d'erreur : son message peut contenir une adresse
  const result = await run().then(
    (response) => response.status,
    (error) => error.name
  );
  const ok = result === status;
  console.log(`${ok ? '✅' : '❌'} ${name} (${result})`);
  return ok;
}

async function failing(list) {
  const failed = [];
  for (const check of list) {
    if (!(await passes(check))) failed.push(check);
  }
  return failed;
}

let failed = await failing(checks);
if (failed.length > 0) {
  console.log(`Second essai dans ${RETRY_DELAY_MS / 1000} s`);
  await setTimeout(RETRY_DELAY_MS);
  failed = await failing(failed);
}
if (failed.length > 0) process.exitCode = 1;
