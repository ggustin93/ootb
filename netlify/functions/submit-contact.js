import { Api } from 'nocodb-sdk';
import { tableAnswers } from '../lib/table-answers.js';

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

const MAX_BODY_BYTES = 20 * 1024;
const EMAIL_REGEX = /^[^\s@,;]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u;
const MIN_MESSAGE_WORDS = 3;
const MAX_MESSAGE_LENGTH = 5000;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

const parseBody = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

// Message destiné au visiteur si l'envoi ne respecte pas les règles, sinon null.
const refusalMessage = (data) => {
  if (!EMAIL_REGEX.test(text(data.email))) {
    return 'Votre adresse e-mail semble incorrecte : vérifiez-la et réessayez.';
  }

  const message = text(data.message);
  const wordCount = message.split(/\s+/).filter(Boolean).length;
  if (wordCount < MIN_MESSAGE_WORDS) {
    return `Votre message est trop court : écrivez au moins ${MIN_MESSAGE_WORDS} mots.`;
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return 'Votre message est trop long : 5 000 caractères au maximum.';
  }
  return null;
};

const refuse = (message) => {
  console.warn('⚠️ Envoi refusé');
  return Response.json({ success: false, message }, { status: 400 });
};

// Netlify n'applique `config` que si la fonction est l'export par défaut, sans export `handler`.
// Avec un `path`, la fonction ne répond plus à /.netlify/functions/… : la limite vaut pour tous les envois.
export const config = {
  path: '/api/submit-contact',
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

export default async (request) => {
  if (request.method === 'GET') {
    const success = await tableAnswers(initNocoDBApi(), NOCODB_ORG_ID, NOCODB_PROJECT_ID, NOCODB_TABLE_ID);
    return Response.json({ success }, { status: success ? 200 : 503 });
  }

  // Gérer les requêtes POST (soumission d'un message de contact)
  if (request.method === 'POST') {
    console.log('🔄 Requête POST reçue à /api/submit-contact');

    try {
      // Simulation permise seulement en local : `netlify dev` fournit CONTEXT="dev"
      const isTestMode = !NOCODB_API_TOKEN && process.env.CONTEXT === 'dev';
      console.log(`🔍 Mode détecté: ${isTestMode ? 'TEST' : 'PRODUCTION'}`);

      const body = await request.text();
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        return refuse('Votre envoi est trop volumineux : raccourcissez votre message et réessayez.');
      }

      // Récupérer les données du formulaire (en JSON)
      const data = parseBody(body);
      if (!data) return refuse('Votre envoi est illisible : vérifiez les informations saisies et réessayez.');

      const refusal = refusalMessage(data);
      if (refusal) return refuse(refusal);

      // Formater les données pour NocoDB selon la structure réelle de la table
      const formattedData = {
        Objet: data.subject || 'Contact depuis le site web',
        Message: text(data.message),
        Auteur: text(data.email),
        Statut: 'En attente de réponse',
      };

      // Mode test - simuler une soumission réussie
      if (isTestMode) {
        console.log('🧪 Mode TEST: simulation de la soumission');

        // Simuler un délai de traitement
        await new Promise((resolve) => setTimeout(resolve, 500));

        console.log('✅ Simulation réussie, envoi de la réponse');

        return Response.json({
          success: true,
          message: 'Merci pour votre message ! Nous vous répondrons dans les plus brefs délais.',
          isTestMode: true,
        });
      }

      // Mode production - envoyer les données à NocoDB
      console.log('🚀 Mode PRODUCTION: envoi des données à NocoDB');

      // Initialiser l'API NocoDB
      const api = initNocoDBApi();
      if (!api) {
        console.error("❌ Échec de l'initialisation de l'API NocoDB");

        return Response.json(
          {
            success: false,
            message:
              'Nous rencontrons actuellement un problème technique. Notre équipe a été informée et travaille à résoudre ce problème. Veuillez réessayer ultérieurement.',
          },
          { status: 500 }
        );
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

        return Response.json({
          success: true,
          message: 'Merci pour votre message ! Nous vous répondrons dans les plus brefs délais.',
          isTestMode: false,
        });
      } catch (error) {
        console.error('❌ Erreur API lors de la soumission:', error.response?.status || error.name);

        return Response.json(
          {
            success: false,
            message:
              "Nous n'avons pas pu envoyer votre message. Veuillez vérifier votre connexion internet et réessayer. Si le problème persiste, contactez-nous par email.",
          },
          { status: 500 }
        );
      }
    } catch (error) {
      console.error('❌ Erreur lors du traitement de la requête:', error.name);

      return Response.json(
        {
          success: false,
          message:
            "Une erreur s'est produite lors du traitement de votre demande. Veuillez vérifier les informations saisies et réessayer.",
        },
        { status: 500 }
      );
    }
  }

  // Méthode non supportée
  return Response.json(
    {
      success: false,
      message: 'Méthode non supportée',
    },
    { status: 405 }
  );
};
