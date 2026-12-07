import * as THREE from 'three'
import { useMemo } from 'react'

/** Blue-hour gradient sky with a warm horizon glow toward the sun (original shader). */
export default function Sky({ sun = new THREE.Vector3(0.8, 0.12, -0.55) }: { sun?: THREE.Vector3 }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { uSun: { value: sun.clone().normalize() } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 vDir; uniform vec3 uSun;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          void main(){
            float y = clamp(vDir.y, -0.2, 1.0);
            vec3 top = vec3(0.035,0.07,0.17); vec3 mid = vec3(0.16,0.17,0.36); vec3 hor = vec3(0.55,0.38,0.52); vec3 low = vec3(0.09,0.10,0.2);
            vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, y)); c = mix(c, top, smoothstep(0.18, 0.75, y)); c = mix(low, c, smoothstep(-0.18, 0.0, y));
            float s = max(dot(normalize(vDir), uSun), 0.0);
            c += vec3(1.0,0.55,0.28) * pow(s, 6.0) * 0.55 * (1.0 - smoothstep(0.05,0.5,y));
            c += vec3(1.0,0.8,0.6) * pow(s, 64.0) * 0.6;
            vec2 g = floor(vDir.xz / max(0.15, vDir.y + 0.15) * 260.0);
            float st = step(0.9975, h(g)) * smoothstep(0.25, 0.6, y);
            c += st * 0.65;
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    [sun],
  )
  return (
    <mesh material={mat} renderOrder={-10}>
      <sphereGeometry args={[1400, 48, 24]} />
    </mesh>
  )
}
