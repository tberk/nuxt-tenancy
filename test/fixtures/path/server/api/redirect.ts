import { defineEventHandler, getQuery, sendRedirect } from 'nuxt/server'

export default defineEventHandler(event => sendRedirect(event, getQuery(event).to === 'external' ? 'https://example.org/login' : '/about?from=api'))
