import { RoundedBox } from '@react-three/drei'
import { useThree } from '@react-three/fiber'

export function Sculpture() {
  const { width, height } = useThree((state) => state.size)
  const scale = Math.min(1, width / height)

  return (
    <group scale={scale} position-y={-1.15 * scale}>
      <mesh castShadow receiveShadow position-y={0.36}>
        <cylinderGeometry args={[0.82, 0.82, 0.72, 80]} />
        <meshStandardMaterial color="#1b8877" />
      </mesh>
      <RoundedBox castShadow receiveShadow args={[2.9, 0.32, 1]} radius={0.06} position-y={0.88}>
        <meshStandardMaterial color="#3755e7" />
      </RoundedBox>
      <mesh castShadow receiveShadow position={[-0.6, 1.72, 0]} rotation-y={0.16}>
        <torusGeometry args={[0.49, 0.19, 40, 96]} />
        <meshStandardMaterial color="#ff5735" roughness={0.38} />
      </mesh>
      <mesh castShadow receiveShadow position={[0.78, 1.5, 0]}>
        <sphereGeometry args={[0.46, 64, 48]} />
        <meshStandardMaterial color="#ffb515" roughness={0.3} />
      </mesh>
      <mesh receiveShadow rotation-x={-Math.PI / 2}>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial transparent color="#473d33" opacity={0.22} />
      </mesh>
    </group>
  )
}
