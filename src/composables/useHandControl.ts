import { ref } from 'vue'
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision'

export type Direction = 'up' | 'down' | 'left' | 'right'

export function useHandControl(onDirection: (dir: Direction) => void) {
  const enabled = ref(false)
  const error = ref<string | null>(null)

  let handLandmarker: HandLandmarker | null = null
  let video: HTMLVideoElement | null = null
  let stream: MediaStream | null = null
  let animFrame = 0
  let lastDirection: Direction | null = null

  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
      })
      video = document.createElement('video')
      video.srcObject = stream
      video.width = 640
      video.height = 480
      video.playsInline = true
      await video.play()

      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/',
      )

      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
      })

      enabled.value = true
      detectLoop()
    } catch (e) {
      error.value = String(e)
    }
  }

  function detectLoop() {
    if (!handLandmarker || !video || video.readyState < 2) {
      animFrame = requestAnimationFrame(detectLoop)
      return
    }

    const results = handLandmarker.detectForVideo(video, performance.now())
    if (results.landmarks && results.landmarks.length > 0) {
      const lm = results.landmarks[0]!
      const wrist = lm[0]!
      const indexTip = lm[8]!

      const dx = indexTip.x - wrist.x
      const dy = indexTip.y - wrist.y

      const threshold = 0.04
      if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
        animFrame = requestAnimationFrame(detectLoop)
        return
      }

      let dir: Direction
      if (Math.abs(dx) > Math.abs(dy)) {
        dir = dx > 0 ? 'right' : 'left'
      } else {
        dir = dy > 0 ? 'down' : 'up'
      }

      if (dir !== lastDirection) {
        lastDirection = dir
        onDirection(dir)
      }
    }

    animFrame = requestAnimationFrame(detectLoop)
  }

  function stop() {
    cancelAnimationFrame(animFrame)
    if (stream) {
      stream.getTracks().forEach((t) => t.stop())
    }
    video = null
    stream = null
    handLandmarker = null
    enabled.value = false
    lastDirection = null
  }

  return { enabled, error, start, stop }
}
