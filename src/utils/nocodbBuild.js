/**
 * Ce build doit-il lire NocoDB ? L'offre NocoDB limite le nombre d'appels par mois.
 * Seule la mise en ligne (production Netlify) lit NocoDB ; GitHub, staging, les aperçus de PR
 * et les builds lancés sur un poste utilisent les données enregistrées dans le dépôt.
 * NOCODB_FETCH=true ou false force le choix.
 */
export function shouldFetchNocoDB(env = process.env) {
  if (env.NOCODB_FETCH) return env.NOCODB_FETCH === 'true';
  return env.NETLIFY === 'true' && env.CONTEXT === 'production';
}

/**
 * Dit si NocoDB est en panne ou a atteint son plafond d'appels : le build garde alors la copie du dépôt.
 * Toute autre erreur (jeton refusé, table introuvable, réponse inattendue) doit arrêter le build,
 * sinon le site resterait figé sans que personne le sache.
 */
export function isNocoDBOutage(error) {
  const source = error?.cause ?? error;
  if (!source?.isAxiosError) return false;
  const { status, data } = source.response ?? {};
  if (!status) return true;
  if (status === 429 || status >= 500) return true;
  return status === 403 && data?.error === 'ERR_PLAN_LIMIT_EXCEEDED';
}
