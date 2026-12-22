/**
 * Contrôle hebdomadaire des tables NocoDB des formulaires (.github/workflows/forms-check.yml).
 *
 * Lit un numéro de ligne dans chaque table où écrivent les fonctions contact, newsletter et fiches :
 * trois appels par semaine sur le plafond mensuel de NocoDB, sans second essai. Rien n'est écrit.
 * Non couvert : une colonne renommée ou un jeton sans droit d'écriture.
 * Le journal est public : il ne reprend jamais la réponse reçue.
 */
const BASE_URL = process.env.NOCODB_BASE_URL || 'https://app.nocodb.com';
const TOKEN = process.env.NOCODB_API_TOKEN;

// Mêmes bases et tables que netlify/functions/submit-*.js (check-nocodb-tables.test.js le vérifie)
const TABLES = [
  { name: 'Contact', project: 'pn7128r4idyluf0', table: 'mza30wqm38wsmib' },
  { name: 'Newsletter', project: 'p41z6qweidro6nu', table: 'm6hnpjey4laav0z' },
  { name: 'Fiches', project: 'pzafxqd4lr77r0v', table: 'mur92i1x276ldbg' },
];

async function answers({ name, project, table }) {
  let ok = false;
  let detail;
  try {
    const response = await fetch(`${BASE_URL}/api/v1/db/data/noco/${project}/${table}?fields=Id&limit=1`, {
      headers: { 'xc-token': TOKEN },
      // Une redirection emporterait le jeton vers une autre adresse
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    detail = response.status;
    const body = await response.json();
    ok = response.status === 200 && Array.isArray(body?.list);
    if (body?.error === 'ERR_PLAN_LIMIT_EXCEEDED') detail += ", plafond d'appels atteint";
  } catch (error) {
    detail ??= error.name;
  }
  console.log(`${ok ? '✅' : '❌'} ${name} (${detail})`);
  return ok;
}

if (!TOKEN) {
  console.log('❌ NOCODB_API_TOKEN absent : aucune table contrôlée');
  process.exitCode = 1;
} else {
  for (const table of TABLES) {
    if (!(await answers(table))) process.exitCode = 1;
  }
}
