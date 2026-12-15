// Vite serves the client of the DevTools tab from its source in this
// repository only. An installed package serves the built client, and never
// loads Vite for it, so Vite stays out of the bundle.
export default {
  externals: ['vite'],
}
