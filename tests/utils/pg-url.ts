export const TEMPLATE_DB = 'playbill_template';

export function urlFor(baseUrl: string, dbName: string) {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}
