/**
 * Dit si une table NocoDB répond, pour le contrôle quotidien des formulaires (scripts/check-forms.mjs).
 * Lit au plus un numéro de ligne, jamais de donnée personnelle.
 */
export async function tableAnswers(api, orgId, projectId, tableId) {
  if (!api) return false;
  try {
    const { list } = await api.dbTableRow.list(
      orgId,
      projectId,
      tableId,
      { fields: 'Id', limit: 1 },
      // Une redirection emporterait le jeton vers une autre adresse
      { maxRedirects: 0, timeout: 10_000 }
    );
    return Array.isArray(list);
  } catch (error) {
    console.error('❌ La table NocoDB ne répond pas:', error.response?.status || error.name);
    return false;
  }
}
