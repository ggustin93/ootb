/**
 * Contrôle quotidien des formulaires (.github/workflows/forms-check.yml).
 *
 * Chaque fonction répond à un GET : `{"success":true}` si elle démarre avec son jeton NocoDB.
 * Aucun appel à NocoDB : ses tables sont lues une fois par semaine par check-nocodb-tables.mjs.
 * Non couvert : Brevo (#59).
 * Le journal est public : il ne reprend jamais la réponse reçue.
 */
import { setTimeout } from 'node:timers/promises';

const SITE_URL = process.env.SITE_URL || 'https://outofthebooks.com';
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS || 60_000);

const FORMS = [
  { name: 'Contact', path: '/api/submit-contact' },
  { name: 'Newsletter', path: '/api/submit-newsletter' },
  { name: 'Fiches', path: '/.netlify/functions/submit-pedagogical-sheet' },
];

async function works({ name, path }) {
  let ok = false;
  let detail;
  try {
    const response = await fetch(SITE_URL + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    detail = response.status;
    ok = response.status === 200 && (await response.json())?.success === true;
  } catch (error) {
    detail ??= error.name;
  }
  console.log(`${ok ? '✅' : '❌'} ${name} (${detail})`);
  return ok;
}

async function broken(forms) {
  const failed = [];
  for (const form of forms) {
    if (!(await works(form))) failed.push(form);
  }
  return failed;
}

let failed = await broken(FORMS);
if (failed.length > 0) {
  console.log(`Second essai dans ${RETRY_DELAY_MS / 1000} s`);
  await setTimeout(RETRY_DELAY_MS);
  failed = await broken(failed);
}
if (failed.length > 0) process.exitCode = 1;
