export default defineNuxtRouteMiddleware((to) => {
  useState('marked').value = to.path
})
