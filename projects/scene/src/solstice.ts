import * as T from 'three'
import { trackSceneFPS } from './sceneFPS'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { SavePass } from 'three/addons/postprocessing/SavePass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export const effects = {
  bloom: 'Bloom', rgb: 'RGB shift', grain: 'Film grain', dots: 'Halftone', shade: 'Vignette',
}
export type Effect = keyof typeof effects
export type Look = Record<Effect, number>
export type Settings = {
  look: Look, mode: 'Original' | 'Split' | 'Effects', split: number, paused: boolean
}

const finish = {
  uniforms: {
    tDiffuse: { value: null }, original: { value: null }, divider: { value: 0 },
    rgb: { value: 0 }, grain: { value: 0 }, dots: { value: 0 }, shade: { value: 0 },
    size: { value: new T.Vector2() }, time: { value: 0 },
  },
  vertexShader: `
    varying vec2 coord;
    void main() {
      coord = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, original;
    uniform float divider, rgb, grain, dots, shade, time;
    uniform vec2 size;
    varying vec2 coord;
    float noise(vec2 p){
      vec3 p3 = fract(vec3(p.xyx) * .1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      if (coord.x < divider) {
        gl_FragColor = texture2D(original, coord);
        return;
      }
      vec2 radial = coord - .5;
      vec2 offset = rgb * (.004 + .14 * dot(radial,radial)) * radial;
      vec3 c = texture2D(tDiffuse, coord).rgb;
      c.r = texture2D(tDiffuse, coord + offset).r;
      c.b = texture2D(tDiffuse, coord - offset).b;
      vec2 pixel = coord * size;
      vec2 grid = fract(mat2(.866,.5,-.5,.866) * pixel / (4. + dots * 6.)) - .5;
      float light = dot(c, vec3(.2126,.7152,.0722));
      float radius = .64 * sqrt(light / (.25 + light));
      float ink = 1. - smoothstep(radius - .06, radius + .06, length(grid));
      c = mix(c, c * (.035 + ink * 1.55), dots);
      c *= 1. - shade * smoothstep(.085,.46,dot(radial,radial));
      float film = noise(floor(pixel) + floor(time * 24.)) - .5;
      c += grain * film * (.032 + .48 * sqrt(max(c,vec3(0.))));
      gl_FragColor = vec4(max(c, vec3(0.)),1.);
    }`
}

function sculpture(scene: T.Scene) {
  const wheel = new T.Group()
  scene.add(wheel)
  const copper = new T.MeshStandardMaterial({ metalness: .55, roughness: .29 })
  const fins = new T.InstancedMesh(new RoundedBoxGeometry(1.53, .066, .56, 2, .032), copper, 112)
  const blade = new T.Object3D()
  const pigment = new T.Color()
  for (let i = 0; i < fins.count; i++) {
    const a = 2 * Math.PI * i / fins.count
    const r = 1.57 + .13 * Math.cos(3 * a)
    blade.position.set(Math.cos(a) * r, Math.sin(a) * r, .22 * Math.sin(3 * a))
    blade.rotation.set(0, 1.5 * a + .6, a, 'ZYX')
    blade.scale.x = .98 + .16 * Math.sin(3 * a)
    blade.updateMatrix()
    fins.setMatrixAt(i, blade.matrix)
    const phase = .5 + .5 * Math.sin(a + .4)
    pigment.set('#6828d6').lerp(new T.Color('#ff4034'), phase)
      .lerp(new T.Color('#ffb75b'), Math.max(0, Math.sin(a * 3 + .6)) ** 2 * .8)
    fins.setColorAt(i, pigment)
  }
  wheel.add(fins)
  const sun = new T.Mesh(new T.SphereGeometry(.56, 64, 40), new T.ShaderMaterial({
    vertexShader: `
      varying vec3 point, viewNormal, eye;
      void main() {
        point = position;
        viewNormal = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        eye = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 point, viewNormal, eye;
      void main() {
        vec3 p = point * 6.;
        for(int i=1;i<=5;i++) {
          float n = float(i);
          p += .8 / n * sin(n * p.yzx + 1.5);
        }
        float veins = .5 + .5 * sin(5. * p.y + 3. * p.x);
        float rim = pow(1. - max(0.,dot(normalize(eye),normalize(viewNormal))), 2.);
        vec3 heat = mix(vec3(2.,.33,.045), vec3(4.,1.94,.52), veins);
        gl_FragColor = vec4(heat + rim * vec3(5.,3.,1.),1.);
      }`
  }))
  scene.add(sun)
  const flame = new T.PointLight(0xff7c31, 14, 6)
  const key = new T.DirectionalLight(0xffddad, 3.6)
  const rim = new T.DirectionalLight(0x9671ff, 6)
  key.position.set(-3, 5, 2)
  rim.position.set(4, -2, -2)
  scene.add(flame, key, rim)

  const tracks = [2.65, 2.84, .76].map((radius, i) => {
    const tilt = new T.Group()
    tilt.rotation.set([.42, -.84, .1][i], .22, -.44, 'ZXY')
    wheel.add(tilt)
    const path = new T.Mesh(new T.TorusGeometry(radius, .005, 6, 240),
      new T.MeshBasicMaterial({ color: new T.Color(0xffae73).multiplyScalar(i === 1 ? .36 : 1.2) }))
    const planet = new T.Mesh(new T.SphereGeometry([.12, .085, .042][i], 32, 20),
      new T.MeshStandardMaterial({ color: 0xffb06a, metalness: .78, roughness: .22 }))
    planet.position.x = radius
    path.add(planet)
    tilt.add(path)
    return path
  })

  const backdrop = new T.Mesh(new T.SphereGeometry(38, 32, 20), new T.ShaderMaterial({
    side: T.BackSide,
    vertexShader: `varying vec3 d;
      void main() {
        vec4 v = modelViewMatrix * vec4(position,1.);
        d = v.xyz;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `varying vec3 d;
      void main(){
        vec2 p = normalize(d).xy;
        vec3 c = vec3(.008,.006,.025);
        c += vec3(.095,.014,.025) * exp(-18. * dot(p,p));
        c += vec3(.012,.004,.07) * exp(-15. * dot(p-vec2(.24,-.15),p-vec2(.24,-.15)));
        gl_FragColor = vec4(c,1.);
      }`
  }))
  const stars = new T.BufferGeometry()
  const random = () => T.MathUtils.seededRandom()
  T.MathUtils.seededRandom(357)
  const positions = new Float32Array(4400 * 3)
  for (let i = 0; i < positions.length; i += 3) {
    new T.Vector3().setFromSphericalCoords(5 + 18 * random(), Math.acos(2 * random() - 1),
      Math.PI * 2 * random()).toArray(positions, i)
  }
  const dust = new T.Points(stars.setAttribute('position', new T.BufferAttribute(positions, 3)),
    new T.PointsMaterial({ size: .025, color: 0xffd5bc, transparent: true, opacity: .62 }))
  scene.add(backdrop, dust)
  return (time: number) => {
    wheel.rotation.set(.11 * Math.sin(.32 * time), .13 * Math.sin(.27 * time), .075 * time - .4)
    sun.rotation.y = -.17 * time
    dust.rotation.y = time * .013
    tracks.forEach((track, i) => { track.rotation.z = i * 2 + time * [.35, -.19, .84][i] })
  }
}

export function studio(canvas: HTMLCanvasElement, initial: Settings) {
  const gl = new T.WebGLRenderer({ canvas, powerPreference: 'high-performance' })
  gl.toneMapping = T.ACESFilmicToneMapping
  gl.toneMappingExposure = 1.1
  const scene = new T.Scene()
  const room = new RoomEnvironment()
  const generator = new T.PMREMGenerator(gl)
  const env = generator.fromScene(room, .04)
  scene.environment = env.texture
  scene.environmentIntensity = .51
  room.dispose()
  generator.dispose()

  const animate = sculpture(scene)
  const camera = new T.PerspectiveCamera(40, 1, .1, 64)
  camera.position.set(3, 1, 8.75)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  orbit.minDistance = 5
  orbit.maxDistance = 14
  const composer = new EffectComposer(gl)
  const save = new SavePass()
  const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 1, .55, .88)
  const color = new ShaderPass(finish)
  color.uniforms.original.value = save.renderTarget.texture
  for (const pass of [new RenderPass(scene, camera), save, bloom, color, new OutputPass()]) composer.addPass(pass)

  let time = 0, last = performance.now(), frame = 0
  let state = initial
  function request() {
    if (!frame) frame = requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = 0
    const { look, mode, split, paused } = state
    if (!paused) time += Math.min(.05, (now - last) / 1000)
    last = now
    animate(time)
    save.enabled = mode === 'Split'
    bloom.enabled = mode !== 'Original' && look.bloom > 0
    bloom.strength = look.bloom * .023
    color.enabled = mode !== 'Original'
    const u = color.uniforms
    u.divider.value = save.enabled ? split / 100 : 0
    u.time.value = time
    for (const key of ['rgb','grain','dots','shade'] as const) u[key].value = look[key] / 100
    composer.render()
    if (!paused) request()
  }
  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const ratio = Math.min(devicePixelRatio, 1.65, Math.sqrt(2200000 / (width * height)))
    camera.aspect = width / height
    camera.fov = 2 * Math.atan(.364 / Math.min(1, camera.aspect)) * 180 / Math.PI
    camera.updateProjectionMatrix()
    gl.setPixelRatio(ratio)
    gl.setSize(width, height, false)
    composer.setPixelRatio(ratio)
    composer.setSize(width, height)
    color.uniforms.size.value.set(width, height)
    request()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  orbit.addEventListener('change', request)
  resize()
  const stopMeter = trackSceneFPS(scene)
  return {
    update(next: Settings) { state = next; request() },
    reset() { time = 0; orbit.reset(); request() },
    dispose() {
      stopMeter()
      observer.disconnect()
      orbit.dispose()
      cancelAnimationFrame(frame)
      for (const pass of composer.passes) pass.dispose()
      composer.dispose()
      scene.traverse(item => {
        if (item instanceof T.InstancedMesh) item.dispose()
        if (item instanceof T.Mesh || item instanceof T.Points) {
          item.material.dispose()
          item.geometry.dispose()
        }
      })
      env.dispose()
      gl.dispose()
    },
  }
}
