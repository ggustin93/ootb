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
  // Erreur reformulée par le script : l'erreur d'axios est dans sa cause.
  // axios range lui-même l'erreur du réseau dans la cause de la sienne : ne pas descendre plus bas.
  const source = error?.isAxiosError ? error : error?.cause;
  if (!source?.isAxiosError) return false;
  const { status, data } = source.response ?? {};
  if (!status) return true;
  if (status === 429 || status >= 500) return true;
  if (status !== 403) return false;
  // NocoDB refuse en JSON ; un 403 d'une autre forme vient d'un intermédiaire (pare-feu, proxy)
  return typeof data !== 'object' || data?.error === 'ERR_PLAN_LIMIT_EXCEEDED';
}
