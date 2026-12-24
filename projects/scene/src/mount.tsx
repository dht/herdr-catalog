import { createRoot, type Root } from 'react-dom/client'
import type { ReactNode } from 'react'

// Vite can evaluate a scene again after a data edit while retaining the DOM.
let root: Root | undefined = import.meta.hot?.data.root
export function mount(scene: ReactNode) {
  root ??= createRoot(document.getElementById('root')!)
  if (import.meta.hot) import.meta.hot.data.root = root
  root.render(scene)
}
