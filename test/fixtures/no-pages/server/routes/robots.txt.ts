export default defineEventHandler(event => 'Sitemap: ' + getSiteConfig(event).url + '/app/sitemap.xml')
