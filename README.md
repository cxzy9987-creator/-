# 🐍 Evolved Snake — 進化版貪食蛇

## 設計理念（150-300 字）

原版貪食蛇只有一種食物、邊界即死、沒有時間壓力。我的進化版從三個方向改造：

**多樣化食物策略** — 五種食物（普通/加速/減速/毒藥/護盾）各有不同形狀與顏色，玩家必須快速辨識並決定是否要吃。吃錯毒藥扣分，吃對護盾則可抵擋一次障礙物或穿越牆壁。

**全新障礙與移動機制** — 場地中有 5 個障礙物，搭配四方邊界穿越，讓移動路線不再只是單純的閃躲。護盾的取捨與時機掌握成為勝負關鍵。

**限時挑戰** — 60 秒倒數迫使玩家積極進食而非慢慢成長。加速食物讓蛇速變快，考驗短期應變力；如何在時間壓力下最大化分數，是本版本的核心樂趣。

**手勢控制（MediaPipe）** — 開啟攝影機後，玩家可用食指指向方向來控制蛇的移動，取代傳統鍵盤操作。這讓操控從按鍵變成真的用手指指路，更直覺也更有沉浸感。

這不是那個老派貪食蛇——這是一場 60 秒的生存挑戰。

---

## 遊玩方式

| 控制 | 按鍵 |
|------|------|
| 方向鍵 / WASD | 移動蛇 |
| Space / 點擊 | Game Over 後重新開始 |
| Tab | 切換鍵盤 ↔ 手勢控制 |

## 開發

```sh
npm install
npm run dev
npm run build
```

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Type-Check, Compile and Minify for Production

```sh
npm run build
```

### Run Unit Tests with [Vitest](https://vitest.dev/)

```sh
npm run test:unit
```

### Run End-to-End Tests with [Cypress](https://www.cypress.io/)

```sh
npm run test:e2e:dev
```

This runs the end-to-end tests against the Vite development server.
It is much faster than the production build.

But it's still recommended to test the production build with `test:e2e` before deploying (e.g. in CI environments):

```sh
npm run build
npm run test:e2e
```

### Lint with [ESLint](https://eslint.org/)

```sh
npm run lint
```
