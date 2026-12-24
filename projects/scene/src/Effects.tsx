import { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { effects, studio, type Effect, type Look, type Settings } from './solstice'
import './effects.css'

const presets: Record<string, Look> = {
  Solar: { bloom: 46, rgb: 17, grain: 15, dots: 0, shade: 52 },
  Analog: { bloom: 23, rgb: 79, grain: 68, dots: 0, shade: 91 },
  Print: { bloom: 12, rgb: 9, grain: 11, dots: 94, shade: 16 },
}
const keys = Object.keys(effects) as Effect[]
const modes = ['Original', 'Split', 'Effects'] as const
const initial: Settings = {
  look: presets.Solar, mode: 'Effects', split: 50, paused: matchMedia('(prefers-reduced-motion: reduce)').matches,
}

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof studio> | null>(null)
  const [failed, fail] = useState(false)
  const [state, set] = useState(initial)
  const { paused, mode, look, split } = state
  const previous = useRef<Look>({ ...initial.look, dots: 80 })
  useLayoutEffect(() => {
    try {
      renderer.current = studio(canvas.current!, initial)
      return () => renderer.current?.dispose()
    } catch (error) {
      console.error(error)
      fail(true)
    }
  }, [])
  useLayoutEffect(() => renderer.current?.update(state), [state])
  function edit(next: Look) {
    for (const key of keys) if (next[key]) previous.current[key] = next[key]
    set({ ...state, look: next, mode: mode === 'Original' ? 'Effects' : mode })
  }
  return <main className="fx">
    <header>
      <a href="/?view=scenes">← Scenes</a>
      <h1>Solstice</h1>
      <button onClick={() => set({ ...state, paused: !paused })}>
        <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden>
          <path d={paused ? 'M3 2L14 8L3 14Z' : 'M3 2H6V14H3ZM10 2H13V14H10Z'}/>
        </svg>{paused ? 'Play' : 'Pause'}
      </button>
    </header>
    <div className="fx-body">
      <section className="fx-view" aria-label="Solstice interactive preview">
        <canvas ref={canvas} aria-label="A glowing sun surrounded by twisting ceramic fins and three orbiting satellites"/>
        {failed && <p>This scene needs WebGL 2. Try a browser with hardware acceleration.</p>}
        {!failed && mode === 'Split' && <>
          <div className="fx-labels"><span>Original</span><span>Effects</span></div>
          <div className="fx-divider" style={{left: split+'%'}}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId)
              e.currentTarget.querySelector('input')?.focus()
            }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              const { left, width } = canvas.current!.getBoundingClientRect()
              const x = Math.round((e.clientX - left) * 100 / width)
              set(current => ({ ...current, split: Math.max(5, Math.min(95, x)) }))
            }}>
            <span aria-hidden>‹ ›</span>
            <input aria-label="Split position" type="range" min="5" max="95" value={split}
              onChange={e => set({ ...state, split: +e.target.value })}/>
          </div>
        </>}
        <small>Drag to orbit · Scroll to zoom</small>
      </section>
      <aside>
        <div className="fx-line"><h2>Post-processing</h2>
          <button className="fx-reset" onClick={() => { renderer.current?.reset(); previous.current = { ...initial.look, dots: 80 }; set(initial) }}>↺ Reset</button>
        </div>
        <div className="fx-modes" role="group" aria-label="Preview mode">
          {modes.map(m => <button key={m} aria-pressed={mode === m} onClick={() => set({...state, mode:m})}>{m}</button>)}
        </div>
        <h3>Presets</h3>
        <div className="fx-presets">
          {Object.entries(presets).map(([name, preset]) => <button key={name}
            aria-pressed={look === preset} onClick={() => edit(preset)}><i/>{name}</button>)}
        </div>
        <h3>Effects</h3>
        {keys.map(key => <div className="fx-filter" key={key}>
          <div className="fx-line">
            <button role="switch" aria-checked={!!look[key]}
              onClick={() => edit({ ...look, [key]: look[key] ? 0 : previous.current[key] })}>
              <i/>{effects[key]}
            </button>
            <output>{look[key]}%</output>
          </div>
          <input type="range" aria-label={effects[key] + ' intensity'} min="0" max="100"
            value={look[key]} onChange={e => edit({ ...look, [key]: +e.target.value })}
            style={{background: 'linear-gradient(to right,#ffae76 '+look[key]+'%,#373640 '+look[key]+'%)'}}/>
        </div>)}
      </aside>
    </div>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
