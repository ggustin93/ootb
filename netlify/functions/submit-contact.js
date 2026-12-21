import { Api } from 'nocodb-sdk';

// Configuration NocoDB - sécurisée car exécutée côté serveur uniquement
const NOCODB_BASE_URL = process.env.NOCODB_BASE_URL || 'https://app.nocodb.com';
const NOCODB_API_TOKEN = process.env.NOCODB_API_TOKEN;
const NOCODB_ORG_ID = process.env.NOCODB_ORG_ID || 'noco';
// IMPORTANT: Utiliser des env vars dédiées pour éviter les conflits entre fonctions.
// Chaque fonction Netlify pointe vers un projet/table NocoDB différent.
const NOCODB_PROJECT_ID = process.env.NOCODB_CONTACT_PROJECT_ID || 'pn7128r4idyluf0';
const NOCODB_TABLE_ID = process.env.NOCODB_CONTACT_TABLE_ID || 'mza30wqm38wsmib';

console.log('🔄 Fonction Netlify submit-contact chargée');
console.log('📝 Configuration:', {
  NOCODB_BASE_URL,
  hasToken: !!NOCODB_API_TOKEN,
  NOCODB_ORG_ID,
  NOCODB_PROJECT_ID,
  NOCODB_TABLE_ID,
});

// Initialiser l'API NocoDB
const initNocoDBApi = () => {
  console.log("🔄 Initialisation de l'API NocoDB...");

  if (!NOCODB_API_TOKEN) {
    console.error('❌ Token API NocoDB manquant');
    return null;
  }

  try {
    const api = new Api({
      baseURL: NOCODB_BASE_URL,
      headers: {
        'xc-token': NOCODB_API_TOKEN,
      },
    });

    console.log('✅ API NocoDB initialisée avec succès');
    return api;
  } catch (error) {
    console.error("❌ Erreur lors de l'initialisation de l'API NocoDB:", error.message);
    return null;
  }
};

// Vérifier si un objet est une erreur API
const isApiError = (error) => {
  return error && typeof error === 'object' && 'response' in error;
};

export const handler = async (event) => {
  // Gérer les requêtes POST (soumission d'un message de contact)
  if (event.httpMethod === 'POST') {
    console.log('🔄 Requête POST reçue à /api/submit-contact');

    try {
      // Vérifier si nous sommes en mode test
      const isTestMode = !NOCODB_API_TOKEN || NOCODB_API_TOKEN.trim() === '';
      console.log(`🔍 Mode détecté: ${isTestMode ? 'TEST' : 'PRODUCTION'}`);

      // Récupérer les données du formulaire (en JSON)
      const data = JSON.parse(event.body);

      // Formater les données pour NocoDB selon la structure réelle de la table
      const formattedData = {
        Objet: data.subject || 'Contact depuis le site web',
        Message: data.message,
        Auteur: data.email,
        Statut: 'En attente de réponse',
      };

      // Mode test - simuler une soumission réussie
      if (isTestMode) {
        console.log('🧪 Mode TEST: simulation de la soumission');

        // Simuler un délai de traitement
        await new Promise((resolve) => setTimeout(resolve, 500));

        console.log('✅ Simulation réussie, envoi de la réponse');

        return {
          statusCode: 200,
          body: JSON.stringify({
            success: true,
            message: 'Merci pour votre message ! Nous vous répondrons dans les plus brefs délais.',
            isTestMode: true,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }

      // Mode production - envoyer les données à NocoDB
      console.log('🚀 Mode PRODUCTION: envoi des données à NocoDB');

      // Initialiser l'API NocoDB
      const api = initNocoDBApi();
      if (!api) {
        console.error("❌ Échec de l'initialisation de l'API NocoDB");

        return {
          statusCode: 500,
          body: JSON.stringify({
            success: false,
            message:
              'Nous rencontrons actuellement un problème technique. Notre équipe a été informée et travaille à résoudre ce problème. Veuillez réessayer ultérieurement.',
            error: 'API NocoDB non initialisée',
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }

      try {
        console.log('🔄 Envoi des données à NocoDB...');
        console.log('📝 Paramètres:', {
          NOCODB_ORG_ID,
          NOCODB_PROJECT_ID,
          NOCODB_TABLE_ID,
        });

        // Envoyer les données à l'API NocoDB
        const result = await api.dbTableRow.create(NOCODB_ORG_ID, NOCODB_PROJECT_ID, NOCODB_TABLE_ID, formattedData);

        console.log('✅ Soumission réussie à NocoDB, Id:', result?.Id ?? result?.id);

        return {
          statusCode: 200,
          body: JSON.stringify({
            success: true,
            message: 'Merci pour votre message ! Nous vous répondrons dans les plus brefs délais.',
            isTestMode: false,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      } catch (error) {
        console.error('❌ Erreur API lors de la soumission:', error.response?.data?.msg || error.message);

        const statusCode = isApiError(error) && error.response?.status ? error.response.status : 500;
        const errorMessage =
          isApiError(error) && error.response?.data?.msg ? error.response.data.msg : error.message || 'Erreur inconnue';

        return {
          statusCode,
          body: JSON.stringify({
            success: false,
            message:
              "Nous n'avons pas pu envoyer votre message. Veuillez vérifier votre connexion internet et réessayer. Si le problème persiste, contactez-nous par email.",
            error: errorMessage,
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }
    } catch (error) {
      console.error('❌ Erreur lors du traitement de la requête:', error.message);

      return {
        statusCode: 500,
        body: JSON.stringify({
          success: false,
          message:
            "Une erreur s'est produite lors du traitement de votre demande. Veuillez vérifier les informations saisies et réessayer.",
          error: error.message || 'Erreur inconnue',
        }),
        headers: {
          'Content-Type': 'application/json',
        },
      };
    }
  }

  // Méthode non supportée
  return {
    statusCode: 405,
    body: JSON.stringify({
      success: false,
      message: 'Méthode non supportée',
    }),
    headers: {
      'Content-Type': 'application/json',
    },
  };
};
