import { useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { trackSceneFPS } from './sceneFPS'

export function SceneMeter() {
  const scene = useThree(state => state.scene)
  useLayoutEffect(() => trackSceneFPS(scene), [scene])
  return null
}
