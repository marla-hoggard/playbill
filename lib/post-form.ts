/** Sends form data to one of the app's own routes, and throws the error message it answers with */
export async function postForm(
  url: string,
  body: FormData,
  { signal }: { signal?: AbortSignal } = {},
): Promise<unknown> {
  const response = await fetch(url, { method: 'POST', body, signal });
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      json && typeof json === 'object' && 'message' in json && typeof json.message === 'string'
        ? json.message
        : `Something went wrong (${response.status})`,
    );
  }
  return json;
}
