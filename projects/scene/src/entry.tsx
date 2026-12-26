const routes = new Map([
  ['balance', { title: 'Balance v1', load: () => import('./versions/balance-v1/main') }],
  ['company', { title: 'Clay Company', load: () => import('./Company') }],
  ['inbox', { title: 'Inbox', load: () => import('./Inbox') }],
  ['openui', { title: 'OpenUI demo', load: () => import('./OpenUIDemo') }],
  ['scenes', { title: 'Scene studies', load: () => import('./Gallery') }],
  ['gantt', { title: 'Gantt', load: () => import('./Gantt') }],
  ['studio', { title: 'Agent studio', load: () => import('./AgentStudio') }],
  ['flow', { title: 'Decision Flow', load: () => import('./DecisionFlow') }],
  ['orbit', { title: 'Orbit', load: () => import('./Orbit') }],
  ['graph', { title: 'Work graph', load: () => import('./Graph') }],
  ['effects', { title: 'Solstice', load: () => import('./Effects') }],
  ['spatial', { title: 'Spatial graph', load: () => import('./SpatialGraph') }],
])
const view = new URLSearchParams(location.search).get('view') ?? ''
const page = routes.get(view) ?? { title: 'Manhattan', load: () => import('./Manhattan') }
document.title = page.title + ' · Scratchpad'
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
  link.href = '?view=scenes'
  link.textContent = 'open the gallery.'
  message.append(retry, ' or ', link)
  document.getElementById('root')!.replaceChildren(message)
})
