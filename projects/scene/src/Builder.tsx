import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import type { Group } from 'three'

type BuilderProps = {
  role: 'agent' | 'subagent' | 'background'
  color: string
  paused: boolean
}

const ivory = '#fff8e5'
const graphite = '#293647'
const sides = [-1, 1]

function HardHat({ color }: { color: string }) {
  return (
    <group position-y={0.17}>
      <mesh castShadow scale={[0.354, 0.227, 0.295]}>
        <sphereGeometry args={[1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={color} roughness={0.31} />
      </mesh>
      <mesh scale={[0.06, 0.244, 0.3]}>
        <sphereGeometry args={[1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh castShadow position-z={0.038} scale-z={0.91}>
        <cylinderGeometry args={[0.396, 0.405, 0.049, 36]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.084, 0.287]} rotation-x={-0.37}>
        <boxGeometry args={[0.092, 0.068, 0.018]} />
        <meshStandardMaterial color={ivory} />
      </mesh>
    </group>
  )
}

export function Builder({ role, color, paused }: BuilderProps) {
  const body = useRef<Group>(null)
  const eyes = useRef<Group>(null)
  const rotor = useRef<Group>(null)
  const drone = role === 'background'
  const assistant = role === 'subagent'
  const time = useRef(drone ? 2.4 : assistant ? 1.2 : 0)

  useFrame((_, delta) => {
    if (paused || !body.current || !eyes.current) return
    time.current += Math.min(delta, 0.05)
    const t = time.current
    body.current.position.y = 0.034 * Math.sin(t * 2.7)
    body.current.rotation.z = 0.036 * Math.sin(t * 1.9)
    eyes.current.scale.y = Math.max(0.1, Math.min(1, Math.abs((t % 4.3) - 3.8) * 11))
    if (rotor.current) rotor.current.rotation.y = t * 8
  })

  return (
    <group ref={body} rotation-y={0.39}>
      <group position-y={drone ? 0 : 0.066} rotation-x={-0.22}>
        {assistant ? (
          <>
            <mesh castShadow scale={[0.34, 0.285, 0.3]}>
              <sphereGeometry args={[1, 28, 18]} />
              <meshStandardMaterial color={ivory} />
            </mesh>
            <group position={[-0.08, 0.22, 0]} rotation-z={0.38}>
              <mesh position-y={0.088}>
                <cylinderGeometry args={[0.016, 0.022, 0.18, 10]} />
                <meshStandardMaterial color={graphite} />
              </mesh>
              <mesh position-y={0.18}>
                <sphereGeometry args={[0.068, 16, 12]} />
                <meshStandardMaterial color={color} />
              </mesh>
            </group>
          </>
        ) : (
          <RoundedBox castShadow args={[0.66, drone ? 0.39 : 0.46, 0.5]} radius={0.135} smoothness={2}>
            <meshStandardMaterial color={ivory} />
          </RoundedBox>
        )}

        {role === 'agent' && <HardHat color={color} />}
        {drone && (
          <>
            <mesh position-y={0.257}>
              <cylinderGeometry args={[0.046, 0.084, 0.16, 16]} />
              <meshStandardMaterial color={graphite} />
            </mesh>
            <group ref={rotor} position-y={0.344}>
              <mesh scale={[0.46, 0.027, 0.094]}>
                <sphereGeometry args={[1, 20, 10]} />
                <meshStandardMaterial color={color} />
              </mesh>
              <mesh>
                <sphereGeometry args={[0.07, 16, 12]} />
                <meshStandardMaterial color={ivory} />
              </mesh>
            </group>
          </>
        )}

        <group position={[0, role === 'agent' ? -0.032 : 0, assistant ? 0.248 : 0.214]}>
          <RoundedBox args={[0.55, 0.295, 0.148]} radius={0.073} smoothness={2}>
            <meshStandardMaterial color="#0a1628" roughness={0.2} />
          </RoundedBox>
          <group ref={eyes}>
            {sides.map(side => (
              <mesh key={side} position={[side * 0.11, 0, 0.075]} scale={[0.039, 0.069, 0.014]}>
                <sphereGeometry args={[1, 16, 12]} />
                <meshBasicMaterial color="#88fff9" toneMapped={false} />
              </mesh>
            ))}
          </group>
        </group>
        {sides.map(side => (
          <mesh key={side} position-x={side * 0.331} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.098, 0.098, 0.077, 20]} />
            <meshStandardMaterial color={color} />
          </mesh>
        ))}
      </group>

      <group position-y={drone ? -0.225 : -0.29}>
        <mesh castShadow scale={[0.216, 0.185, 0.18]}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshStandardMaterial color={color} />
        </mesh>
        <mesh position-y={-0.15}>
          <cylinderGeometry args={[0.146, 0.114, 0.076, 20]} />
          <meshStandardMaterial color={graphite} />
        </mesh>
        {sides.map(side => (
          <group key={side} position={[side * 0.272, 0.032, 0]} rotation-z={side * (drone ? 1.12 : 0.45)}>
            <mesh castShadow>
              <capsuleGeometry args={[0.082, 0.087, 5, 14]} />
              <meshStandardMaterial color={ivory} />
            </mesh>
            <mesh position-y={-0.095}>
              <sphereGeometry args={[0.076, 16, 12]} />
              <meshStandardMaterial color={drone ? color : graphite} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}
