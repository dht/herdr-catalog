import type { Scene } from 'three'

// Herdr polls this value from the preview toolbar. Count the main scene once
// per render, excluding post-processing passes and idle browser refreshes.
export function trackSceneFPS(scene: Scene, host: Pick<Window, 'performance'> = window) {
  const frames: number[] = []
  function sample(now = host.performance.now()) {
    const cutoff = now - 1000
    while (frames.length && frames[0] <= cutoff) frames.shift()
    return frames.length
  }

  const previous = scene.onAfterRender
  const count: Scene['onAfterRender'] = function (this: Scene, ...args) {
    previous.apply(this, args)
    const now = host.performance.now()
    frames.push(now)
    sample(now)
  }
  scene.onAfterRender = count
  Object.defineProperty(host, '__herdrGameFPS', { configurable: true, get: sample })
  return () => {
    if (scene.onAfterRender === count) scene.onAfterRender = previous
    // A replacement canvas can mount before the old one finishes disposal.
    if (Object.getOwnPropertyDescriptor(host, '__herdrGameFPS')?.get === sample) {
      Reflect.deleteProperty(host, '__herdrGameFPS')
    }
  }
}
