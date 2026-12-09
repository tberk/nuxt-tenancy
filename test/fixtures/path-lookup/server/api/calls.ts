import { defineEventHandler } from 'nuxt/server'
import { calls } from '../tenancy'

export default defineEventHandler(() => calls)
