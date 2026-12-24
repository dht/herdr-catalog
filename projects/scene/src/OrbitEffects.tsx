import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector2 } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export const filters = {Bloom:true, 'RGB shift':false, Grain:true, Vignette:true}
export type Filters = typeof filters
const finish = {
  uniforms:{tDiffuse:{value:null},rgb:{value:0},grain:{value:0},shade:{value:0}},
  vertexShader:`
    varying vec2 coord;
    void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
  `,
  fragmentShader:`
    varying vec2 coord;
    uniform sampler2D tDiffuse;
    uniform float rgb,grain,shade;
    void main(){
      vec2 v=coord-.5;
      vec2 shift=rgb*v*(.004+.015*dot(v,v));
      vec3 c=texture2D(tDiffuse,coord).rgb;
      c.r=texture2D(tDiffuse,coord+shift).r;
      c.b=texture2D(tDiffuse,coord-shift).b;
      c*=1.-shade*.73*smoothstep(.03,.45,dot(v,v));
      float g=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
      c+=g*grain*(.004+.052*sqrt(max(c,vec3(0.))));
      gl_FragColor=vec4(max(c,vec3(0.)),1.);
    }
  `,
}

export function OrbitEffects({look}:{look:Filters}) {
  const {gl,scene,camera,size,invalidate}=useThree()
  const effects=useRef<{composer:EffectComposer;bloom:UnrealBloomPass;finish:ShaderPass}|null>(null)
  useLayoutEffect(()=>{
    const composer=new EffectComposer(gl)
    const bloom=new UnrealBloomPass(new Vector2(1,1),1.16,0.62,0.85)
    const color=new ShaderPass(finish)
    for(const pass of [new RenderPass(scene,camera),bloom,color,new OutputPass()]) composer.addPass(pass)
    effects.current={composer,bloom,finish:color}
    return ()=>{
      for(const pass of composer.passes) pass.dispose()
      composer.dispose()
      effects.current=null
    }
  },[gl,scene,camera])
  useLayoutEffect(()=>{
    const fx=effects.current!
    fx.composer.setPixelRatio(gl.getPixelRatio())
    fx.composer.setSize(size.width,size.height)
    invalidate()
  },[size,gl,invalidate])
  useLayoutEffect(()=>{
    const fx=effects.current!
    fx.bloom.enabled=look.Bloom
    fx.finish.uniforms.rgb.value=+look['RGB shift']
    fx.finish.uniforms.grain.value=+look.Grain
    fx.finish.uniforms.shade.value=+look.Vignette
    invalidate()
  },[look,invalidate])
  useFrame(()=>effects.current?.composer.render(),1)
  return null
}
