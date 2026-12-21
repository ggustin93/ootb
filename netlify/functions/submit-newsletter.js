import { Api } from 'nocodb-sdk';
import SibApiV3Sdk from 'sib-api-v3-sdk';

// Configuration NocoDB - sécurisée car exécutée côté serveur uniquement
const NOCODB_BASE_URL = process.env.NOCODB_BASE_URL || 'https://app.nocodb.com';
const NOCODB_API_TOKEN = process.env.NOCODB_API_TOKEN;
const NOCODB_ORG_ID = process.env.NOCODB_ORG_ID || 'noco';
// Variable propre à la newsletter : NOCODB_PROJECT_ID désigne la base des fiches pédagogiques.
const NOCODB_PROJECT_ID = process.env.NOCODB_NEWSLETTER_PROJECT_ID || 'p41z6qweidro6nu';
const NOCODB_NEWSLETTER_TABLE_ID = process.env.NOCODB_NEWSLETTER_TABLE_ID || 'm6hnpjey4laav0z';

// Configuration Brevo
const BREVO_API_KEY = process.env.BREVO_API_KEY;
const BREVO_LIST_ID = parseInt(process.env.BREVO_LIST_ID || '2', 10);

console.log('🔄 Fonction Netlify submit-newsletter chargée');
console.log('📝 Configuration:', {
  NOCODB_BASE_URL,
  hasToken: !!NOCODB_API_TOKEN,
  NOCODB_ORG_ID,
  NOCODB_PROJECT_ID,
  NOCODB_NEWSLETTER_TABLE_ID,
  hasBrevoKey: !!BREVO_API_KEY,
  BREVO_LIST_ID,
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

// Initialiser l'API Brevo
const initBrevoApi = () => {
  try {
    const defaultClient = SibApiV3Sdk.ApiClient.instance;
    const apiKey = defaultClient.authentications['api-key'];
    apiKey.apiKey = BREVO_API_KEY;

    const apiInstance = new SibApiV3Sdk.ContactsApi();
    console.log('✅ API Brevo initialisée avec succès');
    return apiInstance;
  } catch (error) {
    console.error("❌ Erreur lors de l'initialisation de l'API Brevo:", error.message);
    return null;
  }
};

// Fonction pour formater la date au format ISO avec timezone
function formatDateForNocoDB(date) {
  // Format ISO avec timezone (YYYY-MM-DD HH:MM:SS+00:00)
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  // Calculer le décalage horaire en heures et minutes
  const timezoneOffset = -date.getTimezoneOffset();
  const offsetHours = Math.floor(Math.abs(timezoneOffset) / 60);
  const offsetMinutes = Math.abs(timezoneOffset) % 60;
  const timezoneString = `${timezoneOffset >= 0 ? '+' : '-'}${String(offsetHours).padStart(2, '0')}:${String(offsetMinutes).padStart(2, '0')}`;

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}${timezoneString}`;
}

// Ajouter un contact à une liste Brevo
const addContactToBrevoList = async (email) => {
  const api = initBrevoApi();
  if (!api) return false;

  try {
    // Étape 1: Créer ou mettre à jour le contact
    const createContact = new SibApiV3Sdk.CreateContact();
    createContact.email = email;
    createContact.listIds = [BREVO_LIST_ID]; // Ajouter directement à la liste lors de la création

    try {
      // Essayer de créer le contact
      await api.createContact(createContact);
      console.log(`✅ Contact créé et ajouté à la liste ${BREVO_LIST_ID}`);
      return true;
    } catch {
      // Si le contact existe déjà, essayer de l'ajouter à la liste
      console.log("ℹ️ Le contact existe peut-être déjà, tentative d'ajout à la liste...");

      // Étape 2: Si la création échoue, essayer d'ajouter à la liste
      const contactEmails = new SibApiV3Sdk.AddContactToList();
      contactEmails.emails = [email];

      try {
        await api.addContactToList(BREVO_LIST_ID, contactEmails);
        console.log(`✅ Contact ajouté à la liste ${BREVO_LIST_ID}`);
        return true;
      } catch (addError) {
        // Si l'ajout à la liste échoue également, logger l'erreur
        console.error(
          `❌ Erreur lors de l'ajout du contact ${email} à la liste:`,
          addError.response?.body || addError.message
        );

        // Si c'est une erreur "déjà dans la liste", considérer comme un succès
        if (addError.response?.body?.message?.includes('already in list')) {
          console.log(`ℹ️ Le contact est déjà dans la liste ${BREVO_LIST_ID}`);
          return true;
        }

        return false;
      }
    }
  } catch (error) {
    console.error('❌ Erreur lors de la gestion du contact Brevo:', error.response?.body?.code || error.message);
    return false;
  }
};

export const handler = async (event) => {
  // Gérer les requêtes POST (soumission d'un nouvel abonné)
  if (event.httpMethod === 'POST') {
    console.log('🔄 Requête POST reçue pour soumettre un nouvel abonné');

    try {
      // Récupérer les données du formulaire
      const data = JSON.parse(event.body);

      // Vérifier si les données essentielles sont présentes
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!data.email || !emailRegex.test(data.email)) {
        console.error('❌ Données invalides: email manquant ou invalide');
        return {
          statusCode: 400,
          body: JSON.stringify({
            success: false,
            message: "L'adresse email est requise",
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }

      // Formater les données pour NocoDB (3 colonnes actives dans la table)
      const formattedData = {
        Email: data.email,
        "Date d'inscription": formatDateForNocoDB(new Date()),
        'Politique de confidentialité acceptée': data.privacyAccepted === true,
      };

      // Vérifier si le token API est disponible
      if (!NOCODB_API_TOKEN) {
        console.log('⚠️ Mode TEST détecté (pas de token API)');

        // Simuler un délai de traitement
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // Renvoyer une réponse simulée en mode test
        return {
          statusCode: 200,
          body: JSON.stringify({
            success: true,
            mode: 'test',
            message: 'Inscription simulée réussie en mode test',
            data: {
              email: data.email,
              timestamp: new Date().toISOString(),
            },
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }

      // Initialiser l'API NocoDB
      const api = initNocoDBApi();

      if (!api) {
        return {
          statusCode: 500,
          body: JSON.stringify({
            success: false,
            message:
              "Le service d'inscription est temporairement indisponible. Veuillez réessayer dans quelques minutes.",
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }

      // Vérifier si l'email existe déjà
      console.log("🔍 Vérification si l'email existe déjà...");

      try {
        // Vérifier si l'email existe déjà
        const existingSubscribers = await api.dbTableRow.list(
          NOCODB_ORG_ID,
          NOCODB_PROJECT_ID,
          NOCODB_NEWSLETTER_TABLE_ID,
          {
            where: `(Email,eq,${data.email})`,
            limit: 1,
          }
        );

        if (existingSubscribers.list && existingSubscribers.list.length > 0) {
          console.log('⚠️ Email déjà inscrit');

          // Mettre à jour l'abonné existant
          const existingSubscriber = existingSubscribers.list[0];
          const existingId = existingSubscriber.Id || existingSubscriber.id;

          if (!existingId) {
            console.error("❌ Impossible de trouver l'ID de l'abonné existant");
            throw new Error("ID de l'abonné non trouvé");
          }

          await api.dbTableRow.update(NOCODB_ORG_ID, NOCODB_PROJECT_ID, NOCODB_NEWSLETTER_TABLE_ID, existingId, {
            "Date d'inscription": formattedData["Date d'inscription"],
            'Politique de confidentialité acceptée': formattedData['Politique de confidentialité acceptée'],
          });

          console.log('✅ Abonné existant mis à jour avec succès');

          // Ajouter le contact à la liste Brevo si l'API est configurée
          if (BREVO_API_KEY) {
            const brevoResult = await addContactToBrevoList(data.email);
            console.log('📝 Résultat Brevo:', brevoResult);
          }

          return {
            statusCode: 200,
            body: JSON.stringify({
              success: true,
              message: 'Votre inscription a été mise à jour avec succès',
              data: {
                email: data.email,
                updated: true,
                timestamp: new Date().toISOString(),
                formattedDate: formattedData["Date d'inscription"],
              },
            }),
            headers: {
              'Content-Type': 'application/json',
            },
          };
        }

        // Créer un nouvel abonné
        console.log("🔄 Création d'un nouvel abonné...");

        const result = await api.dbTableRow.create(
          NOCODB_ORG_ID,
          NOCODB_PROJECT_ID,
          NOCODB_NEWSLETTER_TABLE_ID,
          formattedData
        );

        console.log('✅ Nouvel abonné créé avec succès, Id:', result?.Id ?? result?.id);

        // Ajouter le contact à la liste Brevo si l'API est configurée
        if (BREVO_API_KEY) {
          const brevoResult = await addContactToBrevoList(data.email);
          console.log('📝 Résultat Brevo:', brevoResult);
        }

        return {
          statusCode: 201,
          body: JSON.stringify({
            success: true,
            message: 'Votre inscription a été enregistrée avec succès',
            data: {
              email: data.email,
              created: true,
              timestamp: new Date().toISOString(),
              formattedDate: formattedData["Date d'inscription"],
              brevoSync: BREVO_API_KEY ? true : false,
            },
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      } catch (error) {
        console.error('❌ Erreur lors de la soumission à NocoDB:', error.response?.data?.msg || error.message);

        return {
          statusCode: 500,
          body: JSON.stringify({
            success: false,
            message:
              "Nous n'avons pas pu enregistrer votre inscription. Veuillez réessayer ou nous contacter si le problème persiste.",
          }),
          headers: {
            'Content-Type': 'application/json',
          },
        };
      }
    } catch (error) {
      const isParseError = error instanceof SyntaxError;
      console.error('❌ Erreur lors du traitement de la requête:', error.message);

      return {
        statusCode: isParseError ? 400 : 500,
        body: JSON.stringify({
          success: false,
          message: isParseError
            ? 'Requête invalide. Veuillez vérifier les données envoyées.'
            : "Le service d'inscription est temporairement indisponible. Veuillez réessayer dans quelques minutes.",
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
