/** Appelle une fonction Netlify (Request → Response) et rend un résultat simple à vérifier. */
export const caller =
  (fn) =>
  async ({ httpMethod, body }) => {
    const response = await fn(new Request('https://example.org/', { method: httpMethod, body }));
    return { statusCode: response.status, body: await response.text() };
  };
