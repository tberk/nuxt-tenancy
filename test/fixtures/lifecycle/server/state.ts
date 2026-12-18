export const state = {
  owner: 'acme',
  lookups: 0,
  hooks: 0,
  hold: false,
  release: undefined as (() => void) | undefined,
}

export const snapshots = new WeakMap<object, { tenant: unknown, tenancy: unknown }>()
