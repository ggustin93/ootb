/**
 * Dit si une table NocoDB répond, pour le contrôle quotidien des formulaires (scripts/check-forms.mjs).
 * Lit au plus un numéro de ligne, jamais de donnée personnelle.
 */
export async function tableAnswers(api, orgId, projectId, tableId) {
  if (!api) return false;
  try {
    const { list } = await api.dbTableRow.list(orgId, projectId, tableId, { fields: 'Id', limit: 1 });
    return Array.isArray(list);
  } catch (error) {
    console.error('❌ La table NocoDB ne répond pas:', error.response?.status || error.name);
    return false;
  }
}
