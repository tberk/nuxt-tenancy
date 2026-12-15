/**
 * Where DevTools keeps its colour scheme, `'auto'`, `'light'` or `'dark'`, in
 * the storage of the app's origin, which the tab shares.
 */
const SCHEME_KEY = 'devframes-color-scheme'

function readScheme(): 'light' | 'dark' | null {
  try {
    const value = localStorage.getItem(SCHEME_KEY)
    return value === 'light' || value === 'dark' ? value : null
  }
  catch {
    return null
  }
}

/**
 * Follows the colour scheme chosen in DevTools, and the system's when DevTools
 * is on `auto`, by setting `data-theme` on the page.
 */
export function followScheme(root: HTMLElement = document.documentElement): void {
  const apply = () => {
    const scheme = readScheme()
    if (scheme)
      root.dataset.theme = scheme
    else
      delete root.dataset.theme
  }
  apply()
  // Fired in every other page of the origin when DevTools changes it.
  window.addEventListener('storage', (event) => {
    if (event.key === SCHEME_KEY || event.key === null)
      apply()
  })
}
