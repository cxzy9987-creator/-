import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import SnakeGame from '@/views/SnakeGame.vue'
import App from '../App.vue'

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/', name: 'snake', component: SnakeGame }],
})

describe('App', () => {
  it('renders the router view', async () => {
    setActivePinia(createPinia())
    router.push('/')
    await router.isReady()
    const wrapper = mount(App, {
      global: { plugins: [router] },
    })
    expect(wrapper.findComponent(SnakeGame).exists()).toBe(true)
  })
})
