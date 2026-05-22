import { createRouter, createWebHistory } from 'vue-router'
import SnakeGame from '@/views/SnakeGame.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'snake', component: SnakeGame },
  ],
})

export default router
