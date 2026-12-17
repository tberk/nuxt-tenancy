export default defineEventHandler(event => getTenantUrl({ id: 'other', site: { url: 'https://broken.test' } }, event))
