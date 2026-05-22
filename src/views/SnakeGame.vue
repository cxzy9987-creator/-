<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useHandControl } from '@/composables/useHandControl'

const GRID_SIZE = 20
const TICK_MS_BASE = 180
const TIMER_SECONDS = 60
const OBSTACLE_COUNT = 5
const COMBO_WINDOW = 2000

const canvas = ref<HTMLCanvasElement | null>(null)

type Point = { x: number; y: number }
type Direction = 'up' | 'down' | 'left' | 'right'
type FoodType = 'normal' | 'speed' | 'slow' | 'poison' | 'shield'

interface Food {
  x: number
  y: number
  type: FoodType
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  color: string
  size: number
}

interface ScorePopup {
  x: number
  y: number
  text: string
  color: string
  life: number
}

interface EnemySnake {
  body: Point[]
  direction: Direction
  tickCounter: number
  color: string
}

const FOOD_CONFIG: Record<FoodType, { color: string; score: number; grow: boolean; shape: 'circle' | 'diamond' | 'square' | 'triangle' | 'star' }> = {
  normal: { color: '#e94560', score: 1, grow: true, shape: 'circle' },
  speed: { color: '#ffd700', score: 2, grow: true, shape: 'diamond' },
  slow: { color: '#00bfff', score: 1, grow: true, shape: 'square' },
  poison: { color: '#9b59b6', score: -1, grow: false, shape: 'triangle' },
  shield: { color: '#ff69b4', score: 3, grow: true, shape: 'star' },
}

const FOOD_WEIGHTS: [FoodType, number][] = [
  ['normal', 40],
  ['speed', 20],
  ['slow', 15],
  ['poison', 15],
  ['shield', 10],
]

let snake: Point[] = []
let obstacles: Point[] = []
let food: Food = { x: 0, y: 0, type: 'normal' }
const score = ref(0)
const gameOver = ref(false)
const paused = ref(false)
const timeLeft = ref(TIMER_SECONDS)
const combo = ref(0)
const foodStats = ref<Record<FoodType, number>>({ normal: 0, speed: 0, slow: 0, poison: 0, shield: 0 })
const maxCombo = ref(0)

let cellSize = 0
let ctx: CanvasRenderingContext2D | null = null
let direction: Direction = 'right'
let nextDirection: Direction = 'right'
let tickMs = TICK_MS_BASE
let hasShield = false
let shieldTimer: ReturnType<typeof setTimeout> | null = null
let lastTime = 0
let accumulator = 0
let rafId = 0
let timerInterval: ReturnType<typeof setInterval> | null = null
let lastEatTime = 0
let particles: Particle[] = []
let popups: ScorePopup[] = []
let gameTime = 0
let enemySnakes: EnemySnake[] = []
let enemyTickCounter = 0

const controlMode = ref<'keyboard' | 'hand'>('keyboard')

function playSound(freq: number, duration: number, type: OscillatorType = 'square', volume = 0.08) {
  try {
    const actx = new AudioContext()
    const osc = actx.createOscillator()
    const gain = actx.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(volume, actx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + duration)
    osc.connect(gain)
    gain.connect(actx.destination)
    osc.start()
    osc.stop(actx.currentTime + duration)
  } catch {}
}

function playEatSound(type: FoodType) {
  if (type === 'poison') {
    playSound(150, 0.3, 'sawtooth', 0.06)
    setTimeout(() => playSound(100, 0.3, 'sawtooth', 0.04), 100)
  } else if (type === 'shield') {
    playSound(600, 0.1, 'sine', 0.06)
    setTimeout(() => playSound(800, 0.15, 'sine', 0.06), 80)
    setTimeout(() => playSound(1000, 0.2, 'sine', 0.06), 160)
  } else if (type === 'speed') {
    playSound(500, 0.08, 'square', 0.05)
    setTimeout(() => playSound(700, 0.08, 'square', 0.05), 60)
  } else {
    playSound(440, 0.1, 'square', 0.05)
    setTimeout(() => playSound(660, 0.1, 'square', 0.05), 60)
  }
}

function playDeathSound() {
  playSound(400, 0.15, 'sawtooth', 0.08)
  setTimeout(() => playSound(250, 0.15, 'sawtooth', 0.06), 150)
  setTimeout(() => playSound(120, 0.4, 'sawtooth', 0.05), 300)
}

function playPauseSound() {
  playSound(500, 0.08, 'sine', 0.04)
  setTimeout(() => playSound(400, 0.08, 'sine', 0.04), 80)
}

function setDirection(dir: Direction) {
  const opposites: Record<Direction, Direction> = {
    up: 'down', down: 'up', left: 'right', right: 'left',
  }
  if (opposites[dir] !== direction) {
    nextDirection = dir
  }
}

const handCtrl = useHandControl(setDirection)

const DIR: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

function randomPoint(exclude: Set<string>): Point {
  let p: Point
  do {
    p = {
      x: Math.floor(Math.random() * GRID_SIZE),
      y: Math.floor(Math.random() * GRID_SIZE),
    }
  } while (exclude.has(`${p.x},${p.y}`))
  return p
}

function pickFoodType(): FoodType {
  const total = FOOD_WEIGHTS.reduce((s, [, w]) => s + w, 0)
  let r = Math.random() * total
  for (const [type, weight] of FOOD_WEIGHTS) {
    r -= weight
    if (r <= 0) return type
  }
  return 'normal'
}

function spawnFood() {
  const occupied = new Set([
    ...snake.map((p) => `${p.x},${p.y}`),
    ...obstacles.map((p) => `${p.x},${p.y}`),
    ...enemySnakes.flatMap((es) => es.body.map((p) => `${p.x},${p.y}`)),
  ])
  const p = randomPoint(occupied)
  food = { x: p.x, y: p.y, type: pickFoodType() }
}

function spawnEnemy() {
  const used = new Set([
    ...snake.map((p) => `${p.x},${p.y}`),
    ...obstacles.map((p) => `${p.x},${p.y}`),
    ...enemySnakes.flatMap((es) => es.body.map((p) => `${p.x},${p.y}`)),
  ])
  const dirs: Direction[] = ['up', 'down', 'left', 'right']
  for (let attempt = 0; attempt < 50; attempt++) {
    const sx = Math.floor(Math.random() * (GRID_SIZE - 4)) + 2
    const sy = Math.floor(Math.random() * (GRID_SIZE - 4)) + 2
    const dir = dirs[Math.floor(Math.random() * 4)]!
    const d = DIR[dir]
    const body: Point[] = [{ x: sx, y: sy }]
    let ok = true
    for (let i = 1; i < 3; i++) {
      const prev = body[i - 1]!
      const p = { x: prev.x - d.x, y: prev.y - d.y }
      if (p.x < 0 || p.x >= GRID_SIZE || p.y < 0 || p.y >= GRID_SIZE || used.has(`${p.x},${p.y}`)) {
        ok = false
        break
      }
      body.push(p)
      used.add(`${p.x},${p.y}`)
    }
    if (ok) {
      const colors = ['#ff9eb5', '#ffb47b', '#b5e6ff', '#c5b4ff']
      enemySnakes.push({
        body,
        direction: dir,
        tickCounter: 0,
        color: colors[Math.floor(Math.random() * colors.length)]!,
      })
      return
    }
  }
}

function spawnParticles(x: number, y: number, color: string, count: number) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = Math.random() * 4 + 1
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      color,
      size: Math.random() * 4 + 2,
    })
  }
}

function init() {
  snake = [
    { x: 5, y: 5 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ]

  const occupied = new Set(snake.map((p) => `${p.x},${p.y}`))
  obstacles = []
  for (let i = 0; i < OBSTACLE_COUNT; i++) {
    const p = randomPoint(occupied)
    obstacles.push(p)
    occupied.add(`${p.x},${p.y}`)
  }

  score.value = 0
  gameOver.value = false
  paused.value = false
  timeLeft.value = TIMER_SECONDS
  direction = 'right'
  nextDirection = 'right'
  tickMs = TICK_MS_BASE
  hasShield = false
  accumulator = 0
  combo.value = 0
  maxCombo.value = 0
  lastEatTime = 0
  gameTime = 0
  particles = []
  popups = []
  foodStats.value = { normal: 0, speed: 0, slow: 0, poison: 0, shield: 0 }
  if (shieldTimer !== null) clearTimeout(shieldTimer)
  shieldTimer = null

  enemyTickCounter = 0
  const usedPositions = new Set(snake.map((p) => `${p.x},${p.y}`))
  obstacles.forEach((o) => usedPositions.add(`${o.x},${o.y}`))
  enemySnakes = []
  const enemyStarts: [Point, Direction, string][] = [
    [{ x: 15, y: 3 }, 'down', '#ff9eb5'],
    [{ x: 3, y: 15 }, 'up', '#ffb47b'],
  ]
  for (const [start, dir, color] of enemyStarts) {
    const body: Point[] = [start]
    for (let i = 1; i < 3; i++) {
      const prev = body[i - 1]!
      const p = { x: prev.x - DIR[dir].x, y: prev.y - DIR[dir].y }
      body.push(p)
    }
    body.forEach((p) => usedPositions.add(`${p.x},${p.y}`))
    enemySnakes.push({
      body,
      direction: dir,
      tickCounter: 0,
      color,
    })
  }

  spawnFood()
}

function wrapPosition(p: Point, d: Direction): Point {
  let { x, y } = p
  if (d === 'left' && x < 0) x = GRID_SIZE - 1
  else if (d === 'right' && x >= GRID_SIZE) x = 0
  else if (d === 'up' && y < 0) y = GRID_SIZE - 1
  else if (d === 'down' && y >= GRID_SIZE) y = 0
  return { x, y }
}

function update() {
  direction = nextDirection
  const d = DIR[direction]
  const head = snake[0]!
  let newHead = { x: head.x + d.x, y: head.y + d.y }

  if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
    if (hasShield) {
      hasShield = false
      newHead = wrapPosition(newHead, direction)
    } else {
      gameOver.value = true
      playDeathSound()
      return
    }
  }

  if (snake.some((seg) => seg.x === newHead.x && seg.y === newHead.y)) {
    gameOver.value = true
    playDeathSound()
    return
  }

  if (obstacles.some((o) => o.x === newHead.x && o.y === newHead.y)) {
    if (hasShield) {
      hasShield = false
    } else {
      gameOver.value = true
      playDeathSound()
      return
    }
  }

  const eatenEnemyIndex = enemySnakes.findIndex((es) =>
    es.body.some((seg) => seg.x === newHead.x && seg.y === newHead.y),
  )
  if (eatenEnemyIndex !== -1) {
    const es = enemySnakes[eatenEnemyIndex]!
    const pts = 5 * Math.min(combo.value >= 2 ? combo.value : 1, 5)
    score.value += pts
    const head = es.body[0]!
    spawnParticles(head.x * cellSize, head.y * cellSize, '#ffd700', 20)
    popups.push({
      x: head.x * cellSize,
      y: head.y * cellSize,
      text: `+${pts} EAT!`,
      color: '#ffd700',
      life: 1,
    })
    playSound(800, 0.08, 'sine', 0.06)
    setTimeout(() => playSound(1000, 0.1, 'sine', 0.06), 80)
    combo.value++
    if (combo.value > maxCombo.value) maxCombo.value = combo.value
    if (food.type === 'normal') snake.push({ ...snake[snake.length - 1]! })
    enemySnakes.splice(eatenEnemyIndex, 1)
    setTimeout(() => spawnEnemy(), 3000)
  }

  snake.unshift(newHead)

  if (newHead.x === food.x && newHead.y === food.y) {
    const cfg = FOOD_CONFIG[food.type]
    foodStats.value[food.type]++

    const now = performance.now()
    if (now - lastEatTime < COMBO_WINDOW) {
      combo.value++
    } else {
      combo.value = 1
    }
    lastEatTime = now
    if (combo.value > maxCombo.value) maxCombo.value = combo.value

    const multiplier = Math.min(combo.value, 5)
    const points = cfg.score * multiplier
    score.value = Math.max(0, score.value + points)

    const foodCX = food.x * cellSize
    const foodCY = food.y * cellSize
    spawnParticles(foodCX, foodCY, cfg.color, 12)
    spawnParticles(foodCX, foodCY, '#fff', 4)

    const popupText = points > 0 ? `+${points}` : `${points}`
    const popupLabel = combo.value >= 2 ? ` ${popupText} x${combo.value}` : popupText
    popups.push({
      x: foodCX,
      y: foodCY,
      text: popupLabel,
      color: combo.value >= 3 ? '#ffd700' : cfg.color,
      life: 1,
    })

    playEatSound(food.type)

    if (food.type === 'speed') {
      tickMs = 120
    } else if (food.type === 'slow') {
      tickMs = 300
    }

    if (food.type === 'shield') {
      hasShield = true
      if (shieldTimer !== null) clearTimeout(shieldTimer)
      shieldTimer = setTimeout(() => { hasShield = false }, 5000)
    }

    if (cfg.grow) {
      spawnFood()
    } else {
      snake.pop()
      spawnFood()
    }
  } else {
    snake.pop()
  }

  enemyTickCounter++
  if (enemyTickCounter % 2 === 0) {
    for (const es of enemySnakes) {
      let d = DIR[es.direction]
      const head = es.body[0]!
      let next = { x: head.x + d.x, y: head.y + d.y }

      const wouldHitWall = next.x < 0 || next.x >= GRID_SIZE || next.y < 0 || next.y >= GRID_SIZE
      const wouldHitObstacle = obstacles.some((o) => o.x === next.x && o.y === next.y)
      const wouldHitOther = enemySnakes.some((other) =>
        other !== es && other.body.some((seg) => seg.x === next.x && seg.y === next.y),
      )
      const wouldHitPlayer = snake.some((seg) => seg.x === next.x && seg.y === next.y)

      if (wouldHitPlayer) {
        const pts = 5 * Math.min(combo.value >= 2 ? combo.value : 1, 5)
        score.value += pts
        spawnParticles(head.x * cellSize, head.y * cellSize, '#ffd700', 20)
        popups.push({
          x: head.x * cellSize,
          y: head.y * cellSize,
          text: `+${pts} EAT!`,
          color: '#ffd700',
          life: 1,
        })
        playSound(800, 0.08, 'sine', 0.06)
        setTimeout(() => playSound(1000, 0.1, 'sine', 0.06), 80)
        combo.value++
        if (combo.value > maxCombo.value) maxCombo.value = combo.value
        if (food.type === 'normal') snake.push({ ...snake[snake.length - 1]! })
        const idx = enemySnakes.indexOf(es)
        if (idx !== -1) enemySnakes.splice(idx, 1)
        setTimeout(() => spawnEnemy(), 3000)
        continue
      }

      if (wouldHitWall || wouldHitObstacle || wouldHitOther) {
        const dirs: Direction[] = ['up', 'down', 'left', 'right']
        const opposites: Record<Direction, Direction> = {
          up: 'down', down: 'up', left: 'right', right: 'left',
        }
        const shuffled = dirs.filter((dd) => dd !== opposites[es.direction]).sort(() => Math.random() - 0.5)
        let found = false
        for (const dd of shuffled) {
          const dd2 = DIR[dd]
          const nn = { x: head.x + dd2.x, y: head.y + dd2.y }
          const hitWall = nn.x < 0 || nn.x >= GRID_SIZE || nn.y < 0 || nn.y >= GRID_SIZE
          const hitObstacle = obstacles.some((o) => o.x === nn.x && o.y === nn.y)
          const hitOther = enemySnakes.some((other) =>
            other !== es && other.body.some((seg) => seg.x === nn.x && seg.y === nn.y),
          )
          const hitPlayer = snake.some((seg) => seg.x === nn.x && seg.y === nn.y)
          if (!hitWall && !hitObstacle && !hitOther) {
            es.direction = dd
            d = DIR[dd]
            next = nn
            found = true
            break
          }
        }
        if (!found) {
          es.direction = opposites[es.direction]
          d = DIR[es.direction]
          next = { x: head.x + d.x, y: head.y + d.y }
        }
      }

      es.body.unshift(next)
      es.body.pop()
    }
  }
}

function resize() {
  const c = canvas.value
  if (!c) return
  c.width = window.innerWidth
  c.height = window.innerHeight
  cellSize = Math.floor(Math.min(c.width, c.height) / GRID_SIZE)
}

function drawStar(c2d: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const spikes = 5
  const outerRadius = r
  const innerRadius = r * 0.4
  c2d.beginPath()
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius
    const angle = (Math.PI / spikes) * i - Math.PI / 2
    const x = cx + Math.cos(angle) * radius
    const y = cy + Math.sin(angle) * radius
    if (i === 0) c2d.moveTo(x, y)
    else c2d.lineTo(x, y)
  }
  c2d.closePath()
  c2d.fill()
}

function drawFoodItem(c2d: CanvasRenderingContext2D, f: Food, ox: number, oy: number, pulse: number) {
  const cfg = FOOD_CONFIG[f.type]
  const cx = ox + f.x * cellSize + cellSize / 2
  const cy = oy + f.y * cellSize + cellSize / 2
  const r = (cellSize / 3) * (1 + 0.15 * Math.sin(pulse))

  c2d.shadowColor = cfg.color
  c2d.shadowBlur = 8
  c2d.fillStyle = cfg.color

  switch (cfg.shape) {
    case 'circle':
      c2d.beginPath()
      c2d.arc(cx, cy, r, 0, Math.PI * 2)
      c2d.fill()
      break
    case 'diamond':
      c2d.beginPath()
      c2d.moveTo(cx, cy - r)
      c2d.lineTo(cx + r, cy)
      c2d.lineTo(cx, cy + r)
      c2d.lineTo(cx - r, cy)
      c2d.closePath()
      c2d.fill()
      break
    case 'square':
      c2d.fillRect(cx - r, cy - r, r * 2, r * 2)
      break
    case 'triangle':
      c2d.beginPath()
      c2d.moveTo(cx, cy - r)
      c2d.lineTo(cx + r, cy + r)
      c2d.lineTo(cx - r, cy + r)
      c2d.closePath()
      c2d.fill()
      break
    case 'star':
      drawStar(c2d, cx, cy, r)
      break
  }

  c2d.shadowBlur = 0
}

function drawSnake(c2d: CanvasRenderingContext2D, ox: number, oy: number) {
  snake.forEach((seg, i) => {
    const t = snake.length > 1 ? i / (snake.length - 1) : 0
    const r = Math.floor(78 * t)
    const g = Math.floor(204 + 30 * (1 - t))
    const b = Math.floor(163 - 60 * (1 - t))
    c2d.fillStyle = i === 0 ? '#4ecca3' : `rgb(${r}, ${g}, ${b})`
    const padding = i === 0 ? 0 : 2
    const radius = i === 0 ? 4 : 3

    const x = ox + seg.x * cellSize + padding
    const y = oy + seg.y * cellSize + padding
    const s = cellSize - padding * 2

    if (i === 0) {
      c2d.shadowColor = '#4ecca3'
      c2d.shadowBlur = 12
    }

    c2d.beginPath()
    c2d.roundRect(x, y, s, s, radius)
    c2d.fill()

    if (i === 0) {
      c2d.shadowBlur = 0
      c2d.fillStyle = 'rgba(255,255,255,0.3)'
      c2d.beginPath()
      c2d.arc(x + s * 0.35, y + s * 0.35, s * 0.12, 0, Math.PI * 2)
      c2d.fill()
    }
  })
}

function drawEnemySnakes(c2d: CanvasRenderingContext2D, ox: number, oy: number) {
  for (const es of enemySnakes) {
    es.body.forEach((seg, i) => {
      const isHead = i === 0
      const bodyColor = isHead ? es.color : '#ffb3c6'
      c2d.fillStyle = bodyColor
      const padding = isHead ? 1 : 3
      const x = ox + seg.x * cellSize + padding
      const y = oy + seg.y * cellSize + padding
      const s = cellSize - padding * 2

      if (isHead) {
        c2d.shadowColor = es.color
        c2d.shadowBlur = 8
      }

      c2d.beginPath()
      c2d.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2)
      c2d.fill()

      if (isHead) {
        c2d.shadowBlur = 0
        const eyeR = s * 0.13
        const eyeY = y + s * 0.32
        const eyeSpacing = s * 0.25

        c2d.fillStyle = '#fff'
        c2d.beginPath()
        c2d.arc(x + s / 2 - eyeSpacing, eyeY, eyeR, 0, Math.PI * 2)
        c2d.fill()
        c2d.beginPath()
        c2d.arc(x + s / 2 + eyeSpacing, eyeY, eyeR, 0, Math.PI * 2)
        c2d.fill()

        c2d.fillStyle = '#333'
        c2d.beginPath()
        c2d.arc(x + s / 2 - eyeSpacing + 0.5, eyeY + 0.5, eyeR * 0.55, 0, Math.PI * 2)
        c2d.fill()
        c2d.beginPath()
        c2d.arc(x + s / 2 + eyeSpacing + 0.5, eyeY + 0.5, eyeR * 0.55, 0, Math.PI * 2)
        c2d.fill()

        c2d.fillStyle = '#fff'
        c2d.beginPath()
        c2d.arc(x + s / 2 - eyeSpacing + 0.8, eyeY - 0.5, eyeR * 0.3, 0, Math.PI * 2)
        c2d.fill()
        c2d.beginPath()
        c2d.arc(x + s / 2 + eyeSpacing + 0.8, eyeY - 0.5, eyeR * 0.3, 0, Math.PI * 2)
        c2d.fill()

        const blushY = y + s * 0.68
        c2d.fillStyle = 'rgba(255, 150, 150, 0.35)'
        c2d.beginPath()
        c2d.ellipse(x + s / 2 - eyeSpacing - 1, blushY, s * 0.15, s * 0.08, 0, 0, Math.PI * 2)
        c2d.fill()
        c2d.beginPath()
        c2d.ellipse(x + s / 2 + eyeSpacing + 1, blushY, s * 0.15, s * 0.08, 0, 0, Math.PI * 2)
        c2d.fill()
      } else {
        c2d.fillStyle = 'rgba(255,150,150,0.2)'
        c2d.beginPath()
        c2d.arc(x + s / 2, y + s / 2, s / 2 - 1, 0, Math.PI * 2)
        c2d.fill()
      }
    })
  }
  c2d.shadowBlur = 0
}

function draw() {
  const c2d = ctx
  const cv = canvas.value
  if (!c2d || !cv) return
  const w = cv.width
  const h = cv.height
  c2d.clearRect(0, 0, w, h)

  const offsetX = Math.floor((w - cellSize * GRID_SIZE) / 2)
  const offsetY = Math.floor((h - cellSize * GRID_SIZE) / 2)
  const pulse = performance.now() / 500

  c2d.fillStyle = '#0a0a1a'
  c2d.fillRect(0, 0, w, h)

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      c2d.fillStyle = (row + col) % 2 === 0 ? '#0f0f2a' : '#1a1a3a'
      c2d.fillRect(
        offsetX + col * cellSize,
        offsetY + row * cellSize,
        cellSize,
        cellSize,
      )
    }
  }

  obstacles.forEach((o) => {
    const x = offsetX + o.x * cellSize
    const y = offsetY + o.y * cellSize
    c2d.fillStyle = '#3a2a2a'
    c2d.fillRect(x + 1, y + 1, cellSize - 2, cellSize - 2)
    c2d.fillStyle = '#5a3a3a'
    c2d.font = `bold ${Math.floor(cellSize * 0.55)}px monospace`
    c2d.textAlign = 'center'
    c2d.textBaseline = 'middle'
    c2d.fillText('✕', x + cellSize / 2, y + cellSize / 2)
  })

  drawFoodItem(c2d, food, offsetX, offsetY, pulse)
  drawSnake(c2d, offsetX, offsetY)
  drawEnemySnakes(c2d, offsetX, offsetY)

  if (hasShield && snake[0]) {
    const head = snake[0]
    const cx = offsetX + head.x * cellSize + cellSize / 2
    const cy = offsetY + head.y * cellSize + cellSize / 2
    const glow = 0.3 + 0.3 * Math.sin(pulse)
    c2d.strokeStyle = `rgba(255, 105, 180, ${glow})`
    c2d.lineWidth = 2
    c2d.beginPath()
    c2d.arc(cx, cy, cellSize / 2 + 3, 0, Math.PI * 2)
    c2d.stroke()
    c2d.strokeStyle = `rgba(255, 105, 180, ${glow * 0.5})`
    c2d.lineWidth = 1
    c2d.beginPath()
    c2d.arc(cx, cy, cellSize / 2 + 6, 0, Math.PI * 2)
    c2d.stroke()
  }

  particles = particles.filter((p) => {
    p.x += p.vx
    p.y += p.vy
    p.vy += 0.05
    p.life -= 0.025
    if (p.life <= 0) return false
    c2d.globalAlpha = p.life
    c2d.fillStyle = p.color
    c2d.fillRect(p.x, p.y, p.size, p.size)
    c2d.globalAlpha = 1
    return true
  })

  popups = popups.filter((p) => {
    p.y -= 1.5
    p.life -= 0.02
    if (p.life <= 0) return false
    c2d.globalAlpha = p.life
    c2d.fillStyle = p.color
    c2d.font = `bold ${Math.floor(cellSize * 0.5 + (1 - p.life) * 4)}px monospace`
    c2d.textAlign = 'center'
    c2d.textBaseline = 'middle'
    c2d.fillText(p.text, offsetX + p.x + cellSize / 2, offsetY + p.y)
    c2d.globalAlpha = 1
    return true
  })

  c2d.fillStyle = '#fff'
  c2d.font = `bold ${Math.floor(cellSize * 0.7)}px monospace`
  c2d.textAlign = 'left'
  c2d.fillText(`SCORE: ${score.value}`, cellSize, cellSize)

  if (combo.value >= 2) {
    c2d.fillStyle = '#ffd700'
    c2d.font = `bold ${Math.floor(cellSize * 0.5)}px monospace`
    c2d.fillText(`COMBO x${combo.value}`, cellSize, cellSize * 1.8)
  }

  c2d.textAlign = 'right'
  const timeColor = timeLeft.value <= 10 ? '#e94560' : '#fff'
  c2d.fillStyle = timeColor
  c2d.font = `bold ${Math.floor(cellSize * 0.7)}px monospace`
  c2d.fillText(`TIME: ${timeLeft.value}s`, w - cellSize, cellSize)
  c2d.textAlign = 'left'

  if (hasShield) {
    c2d.fillStyle = '#ff69b4'
    c2d.font = `${Math.floor(cellSize * 0.5)}px monospace`
    c2d.fillText('🛡 SHIELD', cellSize, cellSize * 2.6)
  }

  if (paused.value) {
    c2d.fillStyle = 'rgba(0, 0, 0, 0.5)'
    c2d.fillRect(0, 0, w, h)
    c2d.fillStyle = '#fff'
    c2d.font = `bold ${Math.floor(cellSize * 1.2)}px monospace`
    c2d.textAlign = 'center'
    c2d.fillText('PAUSED', w / 2, h / 2)
    c2d.font = `${Math.floor(cellSize * 0.5)}px monospace`
    c2d.fillStyle = '#aaa'
    c2d.fillText('Press ESC to resume', w / 2, h / 2 + cellSize)
    return
  }

  if (gameOver.value) {
    c2d.fillStyle = 'rgba(0, 0, 0, 0.7)'
    c2d.fillRect(0, 0, w, h)

    const cx = w / 2
    let gy = h / 2 - cellSize * 2.5

    c2d.fillStyle = '#e94560'
    c2d.font = `bold ${Math.floor(cellSize * 1.3)}px monospace`
    c2d.textAlign = 'center'
    c2d.fillText('GAME OVER', cx, gy)
    gy += cellSize * 1.8

    c2d.fillStyle = '#fff'
    c2d.font = `bold ${Math.floor(cellSize * 0.7)}px monospace`
    c2d.fillText(`FINAL SCORE: ${score.value}`, cx, gy)
    gy += cellSize * 1.2

    if (maxCombo.value >= 2) {
      c2d.fillStyle = '#ffd700'
      c2d.font = `${Math.floor(cellSize * 0.5)}px monospace`
      c2d.fillText(`Best Combo: x${maxCombo.value}`, cx, gy)
      gy += cellSize * 1.2
    }

    c2d.fillStyle = '#aaa'
    c2d.font = `${Math.floor(cellSize * 0.4)}px monospace`
    c2d.fillText(`Normal: ${foodStats.value.normal}  Speed: ${foodStats.value.speed}  Slow: ${foodStats.value.slow}  Poison: ${foodStats.value.poison}  Shield: ${foodStats.value.shield}`, cx, gy)
    gy += cellSize * 1.2

    c2d.font = `${Math.floor(cellSize * 0.45)}px monospace`
    c2d.fillStyle = '#888'
    c2d.fillText('Press SPACE or tap to restart', cx, gy + cellSize * 0.5)
    return
  }
}

function tick() {
  if (gameOver.value || paused.value) return
  update()
}

function gameLoopFn(time: number) {
  const delta = time - lastTime
  lastTime = time
  gameTime += delta
  if (!gameOver.value && !paused.value) {
    accumulator += delta
    while (accumulator >= tickMs) {
      accumulator -= tickMs
      tick()
    }
  }
  draw()
  if (!gameOver.value) {
    rafId = requestAnimationFrame(gameLoopFn)
  }
}

function restart() {
  if (!gameOver.value || paused.value) return
  init()
  lastTime = performance.now()
  accumulator = 0
  rafId = requestAnimationFrame(gameLoopFn)
}

function toggleControl() {
  if (controlMode.value === 'keyboard') {
    controlMode.value = 'hand'
    handCtrl.start()
  } else {
    controlMode.value = 'keyboard'
    handCtrl.stop()
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === ' ' && gameOver.value) {
    e.preventDefault()
    restart()
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (!gameOver.value) {
      paused.value = !paused.value
      playPauseSound()
    }
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    toggleControl()
    return
  }
  if (controlMode.value !== 'keyboard' || paused.value) return
  const map: Record<string, Direction> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
  }
  const d = map[e.key]
  if (!d) return
  e.preventDefault()
  const opposites: Record<Direction, Direction> = {
    up: 'down', down: 'up', left: 'right', right: 'left',
  }
  if (opposites[d] !== direction) {
    nextDirection = d
  }
}

function onClick() {
  if (gameOver.value) restart()
}

onMounted(() => {
  if (canvas.value) {
    ctx = canvas.value.getContext('2d')
  }
  init()
  resize()

  const resetSpeedTimer = setInterval(() => {
    if (tickMs < TICK_MS_BASE) {
      tickMs = Math.min(tickMs + 10, TICK_MS_BASE)
    } else if (tickMs > TICK_MS_BASE) {
      tickMs = Math.max(tickMs - 10, TICK_MS_BASE)
    }
  }, 1000)

  timerInterval = setInterval(() => {
    if (!gameOver.value && timeLeft.value > 0) {
      timeLeft.value--
      if (timeLeft.value <= 0) {
        gameOver.value = true
        playDeathSound()
        draw()
      }
    }
  }, 1000)

  window.addEventListener('resize', resize)
  window.addEventListener('keydown', onKeyDown)
  canvas.value?.addEventListener('click', onClick)

  lastTime = performance.now()
  rafId = requestAnimationFrame(gameLoopFn)

  onUnmounted(() => {
    window.removeEventListener('resize', resize)
    window.removeEventListener('keydown', onKeyDown)
    canvas.value?.removeEventListener('click', onClick)
    cancelAnimationFrame(rafId)
    clearInterval(timerInterval!)
    clearInterval(resetSpeedTimer)
    if (shieldTimer !== null) clearTimeout(shieldTimer)
    handCtrl.stop()
  })
})
</script>

<template>
  <canvas ref="canvas" class="game-canvas" />
  <div class="ui-overlay">
    <button
      v-if="controlMode === 'keyboard'"
      class="ctrl-btn"
      @click="toggleControl"
      title="Switch to hand gesture control (Tab)"
    >
      ⌨️ Keyboard
    </button>
    <button
      v-else
      class="ctrl-btn hand"
      @click="toggleControl"
      title="Switch to keyboard control (Tab)"
    >
      ✋ Hand
    </button>
  </div>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
html, body, #app {
  width: 100%;
  height: 100%;
  overflow: hidden;
}
</style>

<style scoped>
.game-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.ui-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.ctrl-btn {
  position: fixed;
  top: 10px;
  right: 10px;
  pointer-events: auto;
  background: rgba(255, 255, 255, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.3);
  color: #fff;
  padding: 8px 16px;
  border-radius: 20px;
  font-family: monospace;
  font-size: 14px;
  cursor: pointer;
  backdrop-filter: blur(4px);
  transition: all 0.2s;
  z-index: 10;
}

.ctrl-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

.ctrl-btn.hand {
  background: rgba(255, 105, 180, 0.3);
  border-color: #ff69b4;
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 105, 180, 0.4); }
  50% { box-shadow: 0 0 0 8px rgba(255, 105, 180, 0); }
}
</style>
