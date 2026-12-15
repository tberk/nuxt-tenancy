import { createApp } from 'vue'
import App from './App.vue'
import { followScheme } from './theme'
import './style.css'

followScheme()

createApp(App).mount('#app')
