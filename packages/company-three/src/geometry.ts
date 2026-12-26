import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { CompanySite, ModelParts, ProjectProgress } from './types'

const ink = '#101d36'
const trim = '#527195'
const tau = Math.PI * 2

// Bake the many small architectural details into one draw per material.
export function createGeometryBatch() {
  const parts: BufferGeometry[] = []
  function add(shape: BufferGeometry, color: string, x: number, y: number, z: number, yaw = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape
    g.rotateY(yaw).translate(x, y, z)
    const rgb = new Color(color)
    const colors = new Float32Array(g.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    g.setAttribute('color', new Float32BufferAttribute(colors, 3))
    parts.push(g)
  }
  return {
    box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, round = 0) {
      add(round ? new RoundedBoxGeometry(w,h,d,1,round) : new BoxGeometry(w,h,d), color,x,y,z,yaw)
    },
    disc(color: string, x: number, y: number, z: number, r: number, h: number, sides = 36) {
      add(new CylinderGeometry(r,r,h,sides),color,x,y,z,Math.PI/sides)
    },
    ball(color: string, x: number, y: number, z: number, r: number) {
      add(new SphereGeometry(r,12,8),color,x,y,z)
    },
    finish() {
      if (!parts.length) throw new Error('Add a shape before finishing a geometry batch')
      return mergeGeometries(parts)
    },
  }
}

const maxFloors = 12

export function milestoneColor(status: string) {
  switch (status) {
    case 'done': return '#77ffb1'
    case 'active': return '#ffbe61'
    case 'blocked': return '#ff657d'
    default: return '#92b1d4'
  }
}

// A single milestone gets a full storey. Larger sets fit below the camera's top edge.
function constructionHeight(count: number) {
  return .9 + Math.min(maxFloors, count) * .165
}

export function milestoneRoof(progress: ProjectProgress) {
  return constructionHeight(progress.length) + 1.58
}

export function buildDistrictModel(site: CompanySite, design: number | ProjectProgress): ModelParts {
  return typeof design === 'number' ? buildProjectModel(site, design) : buildProjectModel(site, 3, design)
}

function createDeck(color: string) {
  const base = createGeometryBatch(), light = createGeometryBatch()
  base.disc('#121e33',0,-.47,0,2.4,.28,12)
  light.disc(color,0,-.36,0,2.57,.055,12)
  base.disc('#293c5a',0,-.205,0,2.66,.26,12)
  base.disc('#415575',0,-.055,0,2.59,.1,12)
  base.disc('#243851',0,-.01,0,2.51,.026,12)
  for (let i = 0; i < 48; i++) {
    const a = tau * i/48, x = Math.sin(a), z = Math.cos(a)
    light.box(i%4 === 0 ? color : trim,2.36*x,.009,2.36*z,.18,.012,.036,a)
    if (i%4 === 0) light.box(color,2.58*x,-.2,2.58*z,.34,.05,.025,a)
  }
  return {base, light}
}

/** A low workbench for the WebKit view. Leave the entire front half to the crew. */
export function buildWorkSite({color, glass}: CompanySite, progress: ProjectProgress): ModelParts {
  const {base, light} = createDeck(color)
  for (const x of [-1.24, 1.24]) base.box(trim,x,.21,-.91,.36,.42,.82,0,.055)
  base.box(ink,0,.49,-.91,3.38,.2,1.34,0,.075)

  // A small workpiece behind the milestone row.
  base.disc(trim,0,.65,-1.15,.46,.12,8)
  base.disc(glass,0,.89,-1.15,.39,.36,8)
  light.disc(color,0,1.09,-1.15,.4,.04,8)
  base.disc(ink,0,1.16,-1.15,.31,.1,8)

  // Preserve source order. Shaded sides give each block depth and an unlit
  // cap keeps the status legible regardless of camera or lighting direction.
  const steps = progress.slice(0, 12)
  const pitch = Math.min(.68, 3.1 / Math.max(1, steps.length))
  steps.forEach(({status}, i) => {
    const x = (i - (steps.length - 1) / 2) * pitch
    const stripe = milestoneColor(status)
    base.box(stripe,x,.71,-.5,pitch-.05,.24,.34,0,.035)
    light.box(stripe,x,.84,-.5,pitch-.08,.04,.31)
  })
  return [base.finish(), light.finish()]
}

export function buildProjectModel({color, glass}: CompanySite, project: number, progress?: ProjectProgress): ModelParts {
  const index = project % 3
  const {base, light} = createDeck(color)
  // The back half of each deck holds the skyline. The front stays clear for the crew.
  function tower(x: number, z: number, w: number, d: number, floors: number, angle: number) {
    const h = floors * .345
    base.box(ink,x,h/2+.05,z,w,h+.1,d,angle,.05)
    base.box(glass,x,h/2+.09,z,w+.025,h-.07,d+.025,angle,.035)
    for (let f = 0; f < floors; f++) {
      const y = .25+f*.345
      base.box('#314462',x,y-.15,z,w+.09,.076,d+.09,angle,.022)
      for (let side = 0; side < 4; side++) {
        const a = angle + side*Math.PI/2, length = side%2 ? d : w
        const depth = (side%2 ? w : d)/2+.018
        const n = Math.max(2,Math.round(length/.24))
        for (let j=0; j<n; j++) {
          const u = length*((j+.5)/n-.5)
          const lit = (j*7+f*5+side*2+index)%9
          light.box(lit<3 ? color : lit<4 ? '#d0e9ff' : ink,
            x+u*Math.cos(a)+depth*Math.sin(a),y,z-u*Math.sin(a)+depth*Math.cos(a),
            length/n*.63,.13,.018,a)
        }
      }
    }
    light.box(color,x,h+.095,z,w+.09,.045,d+.09,angle)
    base.box(trim,x,h+.18,z,w+.13,.13,d+.13,angle,.04)
    base.box(ink,x,h+.26,z,w*.63,.085,d*.65,angle,.02)
    for (const s of [-1,0,1]) base.box(trim,x+s*.12,h+.31,z,.052,.017,d*.36,angle)
    return h+.31
  }
  if (progress?.length) {
    const floors = progress.slice(0, maxFloors)
    const height = constructionHeight(floors.length)
    const pitch = height / floors.length
    const round = index === 1
    const direction = index === 2 ? -1 : 1
    const x = round ? 0 : -.17 * direction, z = -.89
    const unfinished = progress.some(m => m.status !== 'done')
    // Keep the circular control tower and mirrored office silhouettes. Only the
    // central stack carries status bands. Its service core supports open floors.
    base.box(trim,x,.15+height/2,z,.38,height+.07,.38)
    if (round) base.disc(ink,x,.08,z,1.02,.16)
    else base.box(ink,x,.08,z,1.96,.16,1.3,0,.04)
    floors.forEach(({status}, i) => {
      const y = .16+i*pitch, mid = y+pitch/2
      const done = status === 'done'
      const stripe = milestoneColor(status)
      if (round) {
        const radius = .92 - .2 * i/floors.length
        base.disc('#314462',x,y,z,radius+.05,.06)
        light.disc(stripe,x,y+.04,z,radius+.07,.06)
        if (done) base.disc(glass,x,mid,z,radius,pitch-.05)
        const segments = done ? 24 : 8
        for (let j=0; j<segments; j++) {
          const a = tau*j/segments, sx = x + radius*Math.sin(a), sz = z + radius*Math.cos(a)
          if (done) light.box(j%4 ? color : '#d0e9ff',sx,mid+.02,sz,.14,pitch*.44,.02,a)
          else base.box(trim,sx,mid,sz,.075,pitch,.075,a)
        }
      } else {
        base.box('#314462',x,y,z,1.88,.06,1.21)
        light.box(stripe,x,y+.04,z,1.92,.06,1.25)
        if (done) {
          base.box(glass,x,mid,z,1.79,pitch-.05,1.1)
          for (const side of [-1,1]) {
            for (let j=-3; j<=3; j++) light.box(j%3 ? color : '#d0e9ff',x+j*.24,mid+.02,z+side*.56,.15,pitch*.44,.02)
            for (let j=-1; j<=1; j++) light.box(color,x+side*.9,mid+.02,z+j*.28,.02,pitch*.44,.2)
          }
        } else {
          for (const dx of [-.84,0,.84]) for (const dz of [-.51,.51])
            base.box(trim,x+dx,mid,z+dz,.075,pitch,.075)
        }
      }
      if (!done && pitch > .38) {
        // Waist-high scaffolding is visible even when there is only a single floor.
        if (round) base.disc(trim,x,mid,z,.95,.045)
        else for (const dz of [-.51,.51]) base.box(trim,x,mid,z+dz,1.74,.045,.045)
      }
    })
    const roof = height+.17
    if (round) base.disc(ink,x,roof,z,.85,.09)
    else base.box(ink,x,roof,z,1.94,.09,1.26)
    // Vented utility wings repeat the landmark accents without implying extra floors.
    for (const side of [-1,1]) {
      const sx = side*1.44, h = side === direction && !round ? .81 : .46
      base.box(ink,sx,h/2,-.54,.55,h,.75,.22*side,.035)
      for (const dx of [-.14,0,.14]) light.box(color,sx+dx,h,-.54,.065,.025,.45)
    }
    if (unfinished) {
      const steel = '#efad4c', mast = -1.43*direction, beam = roof+.49
      for (const dx of [-.09,.09]) base.box(steel,mast+dx,beam/2,z,.05,beam,.08)
      for (let y=.28; y<beam; y+=.25) base.box(steel,mast,y,z,.21,.04,.08)
      base.box(steel,-.54*direction,beam,z,2.59,.105,.12)
      base.box(ink,-1.69*direction,beam-.11,z,.28,.19,.24)
      light.box('#ffe08a',mast,beam+.08,z,.2,.11,.18)
      base.box(trim,.55*direction,beam-.16,z,.026,.33,.026)
      light.box('#ffe08a',.55*direction,beam-.32,z,.12,.1,.1)
    } else {
      base.disc(trim,x,roof+.1,z,.34,.14)
      light.disc(color,x,roof+.18,z,.29,.033)
      base.disc(ink,x,roof+.34,z,.044,.33,8)
      light.ball(color,x,roof+.54,z,.084)
    }
  } else if (index === 1) {
    for (let i=0; i<4; i++) {
      const y = .25 + i*.4, r = .88-i*.055
      base.disc(glass,0,y,-.76,r,.4)
      base.disc(ink,0,y-.14,-.76,r+.08,.12)
      base.disc(trim,0,y+.16,-.76,r+.08,.09)
      for(let j=0; j<24; j++) {
        const a = tau*j/24
        light.box((j+i)%4 === 0 ? ink : color,Math.sin(a)*r,y+.01,-.76+Math.cos(a)*r,.148,.132,.018,a)
      }
    }
    base.disc(ink,0,1.73,-.76,.55,.18)
    light.disc(color,0,1.82,-.76,.5,.035)
    base.disc(trim,0,1.89,-.76,.36,.11)
    base.disc(ink,0,2.05,-.76,.047,.36)
    light.ball(color,0,2.24,-.76,.096)
    for(const sign of [-1,1]) tower(1.42*sign,-.62,.61,.77,2,.32*sign)
  } else {
    const left = index === 0
    const apex = tower(left ? -.18 : .49,-1.04,left ? 1.22 : .98,1,left ? 6 : 5,left ? -.32 : .32)
    tower(left ? 1.05 : -.65,-.75,.83,.94,left ? 3 : 4,.29)
    tower(left ? -1.4 : 1.47,-.48,.56,.65,2,-.25)
    const mast = left ? -.18 : .49
    base.disc(trim,mast,apex+.21,-1.04,.031,.43,8)
    light.ball(color,mast,apex+.43,-1.04,.073)
  }
  return [base.finish(),light.finish()]
}

export function buildWorkerModel(role: string, color: string): ModelParts {
  const shell = createGeometryBatch(), lights = createGeometryBatch(), ivory = '#eef7ff'
  shell.box(color,0,.32,0,.38,.34,.32,0,.09)
  shell.box(ink,0,.17,0,.29,.13,.25,0,.05)
  shell.box(ivory,0,.67,0,.73,.51,.52,0,.145)
  shell.box('#071322',0,.66,.208,.61,.32,.17,0,.083)
  for (const s of [-1,1]) {
    lights.box('#80fffc',s*.128,.68,.299,.064,.146,.028,0,.014)
    shell.box(color,s*.36,.65,0,.097,.216,.211,0,.046)
    shell.box(ivory,s*.274,.31,.01,.135,.235,.15,0,.065)
    shell.ball(ink,s*.27,.19,.017,.075)
  }
  if (role === 'Tester') {
    shell.disc(ink,0,.996,0,.024,.216,8)
    lights.ball(color,0,1.12,0,.083)
  } else if (role === 'Explorer') {
    for (const s of [-1,1]) shell.box(color,s*.26,.965,-.03,.115,.254,.15,0,.05)
  } else if (role === 'Lead') {
    shell.box(color,0,.946,0,.145,.186,.39,0,.065)
    lights.box('#ffb95e',0,.98,.2,.08,.095,.04)
  } else if (role === 'Owner') {
    shell.disc('#ffb438',0,.95,0,.234,.11,8)
    for (const s of [-1,0,1]) lights.box('#ffd562',s*.175,1.04,0,.087,s ? .19 : .29,.13)
  } else if (role === 'PR reviewer') {
    shell.disc(ink,0,1.03,0,.052,.24,8)
    shell.box(color,0,1.117,0,.86,.068,.105,0,.032)
    lights.ball('#ff9d85',0,1.14,0,.076)
  } else {
    shell.box(color,0,.904,0,.72,.135,.54,0,.065)
    shell.box(color,0,.849,.27,.78,.052,.21,0,.024)
  }
  lights.disc(color,0,.102,0,.117,.045,14)
  return [shell.finish(),lights.finish()]
}
