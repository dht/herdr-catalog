import { Mesh, Raycaster, Vector2, type Camera, type Object3D } from 'three'
import type { CompanyDrops, CompanyWorker } from './types'

export const ticketMime = 'application/x-clay-ticket'
export type CityTarget = { project: number; worker?: string }
type Coordinates = Pick<MouseEvent, 'clientX' | 'clientY'>

/** Resolve the nearest solid district surface. Worker meshes also identify their parent project. */
export function createCompanyPicker(
  camera: Camera, root: Object3D, canvas: Pick<HTMLElement, 'getBoundingClientRect'>,
) {
  const ray = new Raycaster()
  const point = new Vector2()
  return ({clientX, clientY}: Coordinates): CityTarget | null => {
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    point.set(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height)
    if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return null
    ray.setFromCamera(point, camera)
    for (const {object} of ray.intersectObjects(root.children, true)) {
      if (object instanceof Mesh && object.material.transparent) continue
      let worker: string | undefined
      for (let node: Object3D | null = object; node; node = node.parent) {
        if (typeof node.userData.worker === 'string') worker = node.userData.worker
        const project = node.userData.district
        if (Number.isInteger(project) && project >= 0) return {project, worker}
      }
    }
    return null
  }
}

type DropOptions = CompanyDrops & {
  workers: readonly CompanyWorker[]
  onTarget: (target: CityTarget | null) => void
  pick: (event: Coordinates) => CityTarget | null
}

/** Report intent only. Authorization and ticket lookup remain with the host. */
export function bindCompanyDrops(container: HTMLElement, options: DropOptions) {
  const {onDropWorker, onDropTicket, onDropTemplate, onTarget, workers, pick} = options
  const owner = container.ownerDocument.defaultView
  const leave = () => onTarget(null)
  // WebKit sends viewport fractions. Resolve the visible sign first, then raycast the deck.
  function libraryDrag(event: Event) {
    const data = (event as CustomEvent).detail
    if (!owner || !onDropTemplate || !data || (data.phase !== 'move' && data.phase !== 'drop') ||
        typeof data.template !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(data.template) ||
        !Number.isFinite(data.x) || !Number.isFinite(data.y) ||
        data.x < 0 || data.x > 1 || data.y < 0 || data.y > 1) return leave()
    const clientX = data.x * owner.innerWidth, clientY = data.y * owner.innerHeight
    const el = container.ownerDocument.elementFromPoint(clientX, clientY)
    if (!el || !container.contains(el)) return leave()
    const sign = el.closest<HTMLElement>('[data-clay-project]')
    const project = sign ? Number(sign.dataset.clayProject) : pick({clientX, clientY})?.project
    if (project === undefined || !Number.isInteger(project) || project < 0) return leave()
    if (data.phase === 'move') return onTarget({project})
    leave()
    onDropTemplate(data.template, project)
  }
  function handle(event: DragEvent) {
    const data = event.dataTransfer
    if (!data) return
    const ticket = data.types.includes(ticketMime)
    // Never treat the plain text fallback of a ticket drag as a worker move.
    if (ticket ? !onDropTicket : !onDropWorker || !data.types.includes('text/plain')) return
    const hit = pick(event)
    const target = ticket && !hit?.worker ? null : hit
    if (event.type === 'dragover') onTarget(target)
    else leave()
    if (!target) return
    event.preventDefault()
    if (event.type !== 'drop') return
    if (ticket) {
      const id = data.getData(ticketMime)
      const recipient = workers.find(w => w.id === target.worker && w.project === target.project)
      if (id && recipient) onDropTicket?.(id, recipient.id)
    } else {
      const id = data.getData('text/plain')
      if (workers.some(w => w.id === id)) onDropWorker?.(id, target.project)
    }
  }
  container.addEventListener('dragover', handle)
  container.addEventListener('dragleave', leave)
  container.addEventListener('drop', handle)
  owner?.addEventListener('dragend', leave)
  if (onDropTemplate) owner?.addEventListener('clay-library-drag', libraryDrag)
  return () => {
    container.removeEventListener('dragover', handle)
    container.removeEventListener('dragleave', leave)
    container.removeEventListener('drop', handle)
    owner?.removeEventListener('dragend', leave)
    owner?.removeEventListener('clay-library-drag', libraryDrag)
  }
}

type RobotOptions = Pick<DropOptions, 'workers' | 'pick' | 'onTarget'> & {
  onWorker: (id: string) => void
  onRobotDrop: (id: string, project: number) => void
}

/** A primary press on a bot owns the gesture. Leave all other presses to OrbitControls. */
export function bindRobotDrag(canvas: HTMLCanvasElement, options: RobotOptions) {
  const {pick, workers, onWorker, onRobotDrop, onTarget} = options
  const doc = canvas.ownerDocument
  const owner = doc.defaultView
  let press: {pointer: number; x: number; y: number; worker: CompanyWorker} | undefined
  let badge: HTMLSpanElement | undefined
  let handled = false
  const previous = canvas.style.cursor
  function destination(event: PointerEvent) {
    // Pointer capture retargets events to the canvas, even over the PA controls.
    const el = doc.elementFromPoint(event.clientX, event.clientY)
    if (!el || !canvas.parentElement?.contains(el)) return null
    const sign = el.closest<HTMLElement>('[data-clay-project]')
    const project = sign ? Number(sign.dataset.clayProject) : pick(event)?.project
    return project !== undefined && project !== press?.worker.project &&
      Number.isInteger(project) && project >= 0 ? {project} : null
  }
  function cancel() {
    if (!press) return
    const {pointer} = press
    press = undefined
    badge?.remove()
    badge = undefined
    canvas.style.cursor = previous
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
    onTarget(null)
  }
  function down(event: PointerEvent) {
    if (press || !event.isPrimary || event.button !== 0) return
    handled = false
    const hit = pick(event)
    if (!hit?.worker) return
    const worker = workers.find(w => w.id === hit.worker && w.project === hit.project)
    if (!worker) return
    try { canvas.setPointerCapture(event.pointerId) }
    catch { return } // A released pointer cannot start a reliable drag.
    press = {pointer: event.pointerId, x: event.clientX, y: event.clientY, worker}
    handled = true
    event.stopImmediatePropagation()
    canvas.style.cursor = 'grabbing'
  }
  function move(event: PointerEvent) {
    if (!press || press.pointer !== event.pointerId) return
    event.stopImmediatePropagation()
    if (!badge) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 6) return
      badge = doc.createElement('span')
      badge.textContent = press.worker.name
      badge.style.cssText = 'position:fixed;left:0;top:0;z-index:10;pointer-events:none;background:#0b152aee;color:white;border:1px solid #54e6c0;border-radius:6px;padding:4px 8px;font:600 11px system-ui'
      doc.body.appendChild(badge)
    }
    badge.style.transform = 'translate(' + (event.clientX + 12) + 'px,' + (event.clientY + 12) + 'px)'
    const target = destination(event)
    canvas.style.cursor = target ? 'move' : 'grabbing'
    onTarget(target)
  }
  function end(event: PointerEvent) {
    if (!press || press.pointer !== event.pointerId) return
    event.stopImmediatePropagation()
    const {worker, x, y} = press
    const tap = !badge && Math.hypot(event.clientX - x, event.clientY - y) < 6
    const target = event.type === 'pointerup' && !tap ? destination(event) : null
    cancel()
    if (target) onRobotDrop(worker.id, target.project)
    else if (event.type === 'pointerup' && tap) onWorker(worker.id)
  }
  function click(event: MouseEvent) {
    if (handled) event.stopImmediatePropagation()
    handled = false
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') cancel()
  }
  const events = new AbortController()
  const capture = {capture:true, signal:events.signal}
  canvas.addEventListener('pointerdown', down, capture)
  canvas.addEventListener('pointermove', move, capture)
  canvas.addEventListener('pointerup', end, capture)
  canvas.addEventListener('pointercancel', end, capture)
  canvas.addEventListener('lostpointercapture', end, capture)
  canvas.addEventListener('click', click, capture)
  owner?.addEventListener('keydown', escape, capture)
  owner?.addEventListener('blur', cancel, capture)
  return () => { events.abort(); cancel() }
}
