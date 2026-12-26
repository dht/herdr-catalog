import { companyPanel, companySwitcher } from './companySwitcher'
import './companySwitcher.css'

const routes = new Map([
  ['balance', { title: 'Balance v1', load: () => import('./versions/balance-v1/main') }],
  ['company', { title: 'Command Center', load: () => import('./Company') }],
  ['sqlite', { title: 'SQLite reader', load: () => import('./SQLiteViewer') }],
  ['scenes', { title: 'Scene studies', load: () => import('./Gallery') }],
  ['gantt', { title: 'Gantt', load: () => import('./Gantt') }],
  ['studio', { title: 'Agent studio', load: () => import('./AgentStudio') }],
  ['graph', { title: 'Work graph', load: () => import('./Graph') }],
  ['spatial', { title: 'Spatial graph', load: () => import('./SpatialGraph') }],
])
const query = new URLSearchParams(location.search)
const panel = companyPanel(query, location.port)
if (panel === 'tree') routes.set('tree', { title: 'Work tree', load: () => import('./WorkTree') })
if (panel) document.getElementById('root')!.before(companySwitcher(document, panel))
const page = routes.get(panel ?? (query.get('view') || 'company')) ?? routes.get('scenes')!
document.title = page.title + ' · Clay'
void page.load().catch(error => {
  console.error(error)
  const message = document.createElement('p')
  message.setAttribute('role', 'alert')
  message.style.cssText = 'font:16px/1.6 system-ui;margin:10vh auto;max-width:28rem;padding:24px'
  message.textContent = page.title + ' could not load. '
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'Reload page'
  retry.style.cssText = 'cursor:pointer;padding:7px 12px;border-radius:7px;background:#6043c7;color:white;border:none'
  retry.addEventListener('click', () => location.reload())
  const link = document.createElement('a')
  const webkit = location.origin === 'http://127.0.0.1:5186'
  link.href = webkit ? '/studio/gallery' : '?view=scenes'
  link.textContent = webkit ? 'Open gallery' : 'open the gallery.'
  message.append(retry, ' or ', link)
  document.getElementById('root')!.replaceChildren(message)
})
