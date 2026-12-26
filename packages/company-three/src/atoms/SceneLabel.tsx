import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useFrame, useThree } from '@react-three/fiber'
import { type Group, Vector3 } from 'three'

export type SceneLabelProps = {
  position: [number, number, number]
  layer: number
  /** Maximum horizontal span in world units on an orthographic camera. */
  maxSpan?: number
  children: ReactNode
}

// DOM buttons remain keyboard accessible while their anchors move with the scene.
export function SceneLabel({position, layer, maxSpan, children}: SceneLabelProps) {
  const parent = useThree(state => state.gl.domElement.parentElement)
  const anchor = useRef<Group>(null)
  const target = useRef<{el: HTMLDivElement; root: Root} | null>(null)
  const point = useRef(new Vector3())

  useLayoutEffect(() => {
    if (!parent) return
    const el = document.createElement('div')
    el.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;width:max-content'
    parent.appendChild(el)
    const root = createRoot(el)
    target.current = {el, root}
    return () => {
      target.current = null
      el.remove()
      // Let the enclosing Three renderer finish its commit before disposing the DOM root.
      queueMicrotask(() => root.unmount())
    }
  }, [parent])

  useLayoutEffect(() => {
    if (!target.current) return
    target.current.el.style.zIndex = String(layer)
    target.current.root.render(children)
  }, [parent, children, layer])

  useFrame(({camera, size}) => {
    if (!anchor.current || !target.current) return
    const p = anchor.current.getWorldPosition(point.current).project(camera)
    const {style} = target.current.el
    const maxWidth = maxSpan ? Math.max(50, Math.floor(maxSpan * camera.zoom)) + 'px' : ''
    if (style.maxWidth !== maxWidth) style.maxWidth = maxWidth
    style.visibility = Math.abs(p.z) <= 1 ? 'visible' : 'hidden'
    const transform = `translate3d(${(1+p.x)*size.width/2}px,${(1-p.y)*size.height/2}px,0) translate(-50%,-50%)`
    if (style.transform !== transform) style.transform = transform
  })
  return <group ref={anchor} position={position}/>
}
