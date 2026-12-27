export async function api(path, { method = 'GET', body } = {}) {
  let response;
  let data;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    data = await response.json();
  } catch {
    throw new Error('Could not reach the server. Is it running? Start it with npm run dev.');
  }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
