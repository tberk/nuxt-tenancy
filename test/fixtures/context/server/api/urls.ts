export default defineEventHandler(event => Promise.all([
  getTenantUrl('acme', event),
  getTenantUrl({ id: 'globex', site: { url: 'http://acme.test' } }, event),
  getTenantUrl('globex', event),
]))
