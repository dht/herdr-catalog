const panels = [
  {id:'company', name:'Active Sites', path:'M3 21V8l10-5v18m0-10h7v10M2 21h20M7 10v1m3-2v1m-3 4v1m3-2v1m6 1h1m-1 3h1'},
  {id:'tree', name:'Work tree', path:'M4 4h5v5H4zM6.5 9v10H14m-7.5-7H14m0-2h6v4h-6zm0 7h6v4h-6z'},
  {id:'gantt', name:'Gantt', path:'M4 3v18m4-15h7v2H8zm3 5h9v2h-9zm-3 5h5v2H8z'},
  {id:'graph', name:'Work graph', path:'M4 12h5m5-2 4-4m-4 8 4 4M2 10h4v4H2zm8 0h4v4h-4zm8-7h4v4h-4zm0 14h4v4h-4z'},
  {id:'spatial', name:'Spatial graph', path:'m12 2 9 5v10l-9 5-9-5V7zm0 20V12l9-5M3 7l9 5'},
] as const

type Panel = typeof panels[number]['id']

const available = (port:string) => port === '5186' ? panels : panels.filter(p => p.id !== 'tree')

export function companyPanel(query: URLSearchParams, port = ''): Panel | undefined {
  if ((query.get('view') || 'company') !== 'company' || query.get('controls') === '1' ||
      ['godot','unity'].includes(query.get('engine') ?? '')) return
  return available(port).find(panel => panel.id === query.get('panel'))?.id ?? 'company'
}

// Sibling of the app root so changing the panel mounts only the requested scene.
export function companySwitcher(doc: Document, active: Panel) {
  const nav = doc.createElement('nav')
  nav.className = 'company-switcher'
  nav.dataset.panel = active
  nav.setAttribute('aria-label','Company views')
  for (const {id,name,path} of available(doc.location.port)) {
    const link = doc.createElement('a')
    // The native library drop handler matches the city URL exactly.
    link.href = id === 'company' ? '?view=company' : '?view=company&panel=' + id
    link.title = name
    link.setAttribute('aria-label', name)
    if (id === active) link.setAttribute('aria-current','page')
    const icon = doc.createElementNS('http://www.w3.org/2000/svg','svg')
    icon.setAttribute('viewBox','0 0 24 24')
    icon.setAttribute('aria-hidden','true')
    const shape = doc.createElementNS(icon.namespaceURI,'path')
    shape.setAttribute('d',path)
    icon.append(shape)
    link.append(icon)
    nav.append(link)
  }
  return nav
}
