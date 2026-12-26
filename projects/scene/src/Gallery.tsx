import { mount } from './mount'
import './gallery.css'

const range = (count: number) => Array.from({length:count}, (_,i) => i)
const colors = ['#d0a3ff','#67caff','#5ce7bb','#ff709d','#f8c46c']

function Nodes({depth}:{depth:boolean}) {
  const points = range(25).map(i => {
    const a = i*2.4
    const r = Math.sqrt(i/25)
    const z = depth ? Math.sin(i*1.99) : 0
    return {x:280+Math.cos(a)*192*r, y:110+Math.sin(a)*91*r, z,
      size: i===0 ? 18 : depth ? (10+z*6) : (i<6 ? 11 : 5), color:colors[i===0 ? 0 : i<6 ? 1 : 2+i%3]}
  })
  return <>
    <defs><radialGradient id="sheen" cx=".32" cy=".24" r=".8">
      <stop stopColor="white" stopOpacity=".95"/><stop offset=".44" stopColor="white" stopOpacity="0"/>
      <stop offset="1" stopColor="#10092c" stopOpacity=".86"/>
    </radialGradient></defs>
    {depth && range(4).map(i=><ellipse key={i} cx="280" cy="110" rx="190" ry="60"
      transform={`rotate(${i*39} 280 110)`} fill="none" stroke="#81c6fc" opacity=".23"/>)}
    {points.slice(1).map((p,i)=>{
      const q = points[i<5 ? 0 : i%5+1]
      return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={p.color} opacity={depth ? .4 : .65} strokeWidth={depth?1:1.5}/>
    })}
    {[...points].sort((a,b)=>a.z-b.z).map(({x,y,z,size,color},i)=>
      <g key={i} transform={`translate(${x} ${y})`} opacity={.87+z*.13}>
        <circle r={size+5} fill={color} opacity=".14"/><circle r={size} fill={color}/>
        {depth && <circle r={size} fill="url(#sheen)"/>}
      </g>)}
  </>
}

const views = [
  ['Work graph', 'Trace a decision to its epic. Drag to pan and scroll to zoom.', 'graph', <Nodes depth={false}/>],
  ['Spatial graph', 'Rotate the network and select a node to highlight its branch.', 'spatial', <Nodes depth/>],
] as const

function Gallery() {
  return <main>
    <header><div><span>CLAY</span> / 01–{String(views.length).padStart(2, '0')}</div><h1>Scene studies</h1>
      <nav><a href="?view=balance">Balance v1</a><a href="?view=studio">Agent studio</a></nav>
    </header>
    <section>{views.map(([name,copy,path,art],i)=>
      <a href={'?view='+path} key={name}>
        <svg viewBox="0 0 560 220" aria-hidden="true">
          {range(110).map(n=><circle key={n} cx={n*53.7%560} cy={n*n*11.3%220} r={n%3*.34+.25} fill="#c5d7ff" opacity=".46"/>)}
          {art}
        </svg>
        <div className="caption"><b>0{i+1}</b><div><h2>{name}</h2><p>{copy}</p></div><span>↗</span></div>
      </a>)}</section>
  </main>
}

mount(<Gallery/>)
