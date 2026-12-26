import { mount } from './mount'
import './gallery.css'

const range = (count: number) => Array.from({length:count}, (_,i) => i)
const colors = ['#d0a3ff','#67caff','#5ce7bb','#ff709d','#f8c46c']

function Towers() {
  return <>
    <defs>{['#16b58c','#5578f2','#fa794b'].map((fill,i)=>
      <linearGradient id={'floor'+i} key={fill}>
        <stop stopColor={fill}/><stop offset=".22" stopColor={fill}/>
        <stop offset=".5" stopColor={fill}/><stop offset="1" stopColor="#182655"/>
      </linearGradient>)}</defs>
    <g transform="translate(285 151) scale(1 .42) rotate(-30)">
      {range(27).map(i=><path key={i} d={`M${i*28-364} -450v900M-450 ${i*28-364}h900`} stroke="#91b8cc" opacity=".4"/>)}
      <rect x="-170" y="-124" width="340" height="248" rx="13" fill="#84abba"/>
      <rect x="-170" y="-137" width="340" height="248" rx="13" fill="#ffffff"/>
      <path d="M-165 -18H165M-75 -131V105M78 -131V105" stroke="#cbd9e2" strokeWidth="16"/>
    </g>
    {[[276,138,13,1],[398,158,7,2],[188,183,10,0]].map(([x,y,count,c])=>
      <g key={x} transform={`translate(${x} ${y})`}>
        <ellipse rx="52" ry="18" fill="#2b507d" opacity=".16" cx="6" cy="3"/>
        {range(count).map(i=><g key={i} transform={`translate(0 ${-i*8})`}>
          <ellipse rx="39" ry="14" fill="#fcffff"/>
          <path d="M-36 -10h72v8a36 12 0 0 1 -72 0Z" fill={`url(#floor${i<count*0.55?0:c})`}/>
        </g>)}
        <ellipse cx="0" cy={-count*8} rx="39" ry="14" fill="#fcffff"/>
        <g transform={`translate(0 ${-count*8}) scale(1 .35)`} stroke="#fff" strokeWidth="1.8">
          {['#16b58c','#16b58c',c===2?'#fa794b':'#5578f2','#bccad8'].map((fill,j)=>
            <path key={j} transform={`rotate(${j*90})`} d="M0 0V-37A37 37 0 0 1 37 0Z" fill={fill}/>)}
        </g>
      </g>)}
  </>
}

function Sun() {
  return <>
    <defs>
      <radialGradient id="sun"><stop stopColor="#fffde5"/><stop offset=".33" stopColor="#ffdf88"/>
        <stop offset=".54" stopColor="#ff623d" stopOpacity=".7"/><stop offset="1" stopColor="#fc2037" stopOpacity="0"/></radialGradient>
      <linearGradient id="rib" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#ffcb69"/><stop offset=".52" stopColor="#ff5741"/><stop offset="1" stopColor="#7737dd"/></linearGradient>
    </defs>
    <g transform="translate(280 110) rotate(-25)">
      <ellipse rx="216" ry="56" fill="none" stroke="#ffce6e" opacity=".52"/>
      <circle cx="-216" r="4" fill="#ffecc5"/>
      <ellipse rx="161" ry="102" fill="none" stroke="#ffc664" opacity=".5" transform="rotate(36)"/>
      <g transform="scale(.84 1)">{range(60).map(i=>
        <path key={i} transform={`rotate(${i*6})`} d="M39 -4Q65 -32 105 -21L91 -13Q69 -25 42 2Z" fill="url(#rib)"/>)}</g>
      <circle r="82" fill="url(#sun)"/>
      <circle r="28" fill="#fff5bb"/>
    </g>
  </>
}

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

function Schedule() {
  return <g transform="translate(54 30)">
    {range(19).map(i=><path key={i} d={`M${i*25},0v160`} stroke="#dbd5ec"/>)}
    {[0,0,3,5,2,8,10,12].map((offset,i)=>
      <g key={i} transform={`translate(${offset*25} ${i*21})`}>
        {i%4===0 ? <rect width="310" height="6" rx="3" fill="#6446b4"/> :
          range(6).map(j=><rect key={j} x={j*25+1} width="23" height="15" rx="3"
            fill={j<3?'#74cdb2':j===3?(i===6?'#ff9056':'#7353cf'):'#d7d2e4'}/>)}
      </g>)}
  </g>
}

function Planets() {
  return <>
    {[[204,108,66,'#ff774c'],[330,130,39,'#7767fc'],[397,55,24,'#e959a7']].map(([x,y,r,color],i)=>
      <g key={i} transform={`translate(${x} ${y}) rotate(-20)`}>
        <defs><radialGradient id={'planet'+i} cx=".35" cy=".22" r=".8">
          <stop stopColor="#fff5d9"/><stop offset=".39" stopColor={String(color)}/><stop offset="1" stopColor="#2b173f"/>
        </radialGradient></defs>
        <circle r={r} fill={`url(#planet${i})`}/>
        <ellipse rx={Number(r)*1.55} ry={Number(r)*.35} fill="none" stroke={String(color)} strokeWidth="3"/>
      </g>)}
  </>
}

function DecisionMap() {
  const accent = ['#af9bfa', '#55dbc0', '#ffab70']
  const paths = ['M0 17 9 13 19 16 30 6 40 9 50 3 58 5 70 0',
    'M0 12H16L20 4 26 19 31 2 36 12H47L52 6 58 12H70',
    'M0 16 10 12 20 15 32 6 42 11 55 7 63 9 70 1']
  return <>
    <defs>
      <pattern id="flow-dots" width="14" height="14" patternUnits="userSpaceOnUse">
        <circle r="1.1" cx="7" cy="7" fill="#33394a"/>
      </pattern>
      <radialGradient id="flow-glow">
        <stop stopColor="#9172f0" stopOpacity=".45"/><stop offset="1" stopColor="#7854d7" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <rect width="560" height="220" fill="#111420"/>
    <rect width="560" height="220" fill="url(#flow-dots)"/>
    <circle cx="280" cy="110" r="124" fill="url(#flow-glow)"/>
    {accent.map((color,i)=>{
      const y=46+i*64
      return <g key={color}>
        <path d={`M164 ${y}C215 ${y} 196 ${110+i*12-12} 253 ${110+i*12-12}`}
          fill="none" stroke={color} opacity=".78" strokeWidth="2"/>
        <path d={`M305 ${110+i*12-12}C362 ${110+i*12-12} 342 ${y} 392 ${y}`}
          fill="none" stroke={color} strokeWidth={i===1?3:1.8} strokeDasharray={i===1?'':'5 5'}/>
        <rect x="50" y={y-21} width="114" height="42" rx="9" fill="#1b2130" stroke="#45495e"/>
        <circle cx="164" cy={y} r="4" fill={color}/>
        <circle cx="67" cy={y} r="5" fill={color}/>
        <path d={paths[i]} transform={`translate(82 ${y-10})`} fill="none" stroke={color}
          strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"/>
        <rect x="392" y={y-21} width="118" height="42" rx="9" fill="#1b2130" stroke={i===1?color:'#45495e'}/>
        <circle cx="392" cy={y} r="4" fill={color}/>
        <text x="406" y={y+5} fontWeight="600" fontSize="14" fill="#ebeef7">{['Hold','Pilot','Launch'][i]}</text>
        <text x="500" y={y+5} fontWeight="600" fontSize="13" textAnchor="end" fill={color}>{['0%','10%','100%'][i]}</text>
      </g>
    })}
    <g transform="translate(280 110)">
      <circle r="43" fill="none" stroke="#af9bfa" opacity=".36"/>
      <circle r="34" fill="#241e40" stroke="#af9bfa" strokeWidth="2"/>
      <rect x="-14" y="-14" width="28" height="28" rx="6" fill="#af9bfa" transform="rotate(45)"/>
      <path d="M-8 0l5 5 10-11" stroke="#211b39" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </>
}

const views = [
  ['Manhattan', 'Inspect ticket phases floor by floor and assign a crew.', '', <Towers/>],
  ['Work graph', 'Trace a decision to its epic and replay the work over time.', 'graph', <Nodes depth={false}/>],
  ['Solstice', 'Split the image and tune the light, color and grain.', 'effects', <Sun/>],
  ['Spatial graph', 'Orbit the network and adjust the forces between nodes.', 'spatial', <Nodes depth/>],
  ['Gantt', 'Follow ticket phases on an estimated calendar and inspect blockers.', 'gantt', <Schedule/>],
  ['Orbit', 'Explore epics as planets and inspect their crews.', 'orbit', <Planets/>],
  ['Decision Flow', 'Trace the evidence for a checkout release. Compare three rollout plans and see what happens next.', 'flow', <DecisionMap/>],
] as const

function Gallery() {
  return <main>
    <header><div><span>CLAY</span> / 01–{String(views.length).padStart(2, '0')}</div><h1>Scene studies</h1>
      <nav><a href="?view=balance">Balance v1 ↗</a><a href="?view=company">Company ↗</a><a href="?view=studio">Agent studio ↗</a><a href="?view=inbox">Inbox ↗</a><a href="?view=openui">OpenUI demo ↗</a></nav>
    </header>
    <section>{views.map(([name,copy,path,art],i)=>
      <a className={path==='flow'?'flow-card':undefined} href={path ? '?view='+path : './'} key={name}>
        <svg viewBox="0 0 560 220" aria-hidden="true">
          {i>0 && path!=='gantt' && path!=='flow' && range(110).map(n=><circle key={n} cx={n*53.7%560} cy={n*n*11.3%220} r={n%3*.34+.25} fill="#c5d7ff" opacity=".46"/>)}
          {art}
        </svg>
        <div className="caption"><b>0{i+1}</b><div><h2>{name}</h2><p>{copy}</p></div><span>↗</span></div>
      </a>)}</section>
  </main>
}

mount(<Gallery/>)
