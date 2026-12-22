/**
 * Ce build doit-il lire NocoDB ? L'offre NocoDB limite le nombre d'appels par mois.
 * Seuls la production et les builds lancés sur un poste lisent NocoDB ; GitHub, staging
 * et les aperçus de PR utilisent les données enregistrées dans le dépôt.
 * NOCODB_FETCH=true ou false force le choix.
 */
export function shouldFetchNocoDB(env = process.env) {
  if (env.NOCODB_FETCH) return env.NOCODB_FETCH === 'true';
  if (env.GITHUB_ACTIONS === 'true') return false;
  if (env.NETLIFY === 'true') return env.CONTEXT === 'production';
  return true;
}
