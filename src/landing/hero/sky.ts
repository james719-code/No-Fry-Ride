import type * as THREE from 'three'
import type { SkyPalette } from '../sunModel'

export interface SkySystem {
  mesh: THREE.Mesh
  update: (
    palette: SkyPalette,
    sunDirThree: [number, number, number],
    timeSec: number,
  ) => void
  dispose: () => void
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSunGlow;
  uniform vec3 uCloudLight;
  uniform vec3 uCloudShadow;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += amp * valueNoise(p);
      p = rot * p * 2.03 + vec2(13.7, 7.3);
      amp *= 0.5;
    }
    return v;
  }

  // Broad shapes decide where clouds sit; finer billows eat into their edges
  float cloudDensity(vec2 p) {
    float shape = fbm(p * 0.8);
    float billow = 0.0;
    float amp = 0.5;
    vec2 q = p * 2.6;
    for (int i = 0; i < 4; i++) {
      billow += amp * abs(valueNoise(q) * 2.0 - 1.0);
      q = q * 2.1 + vec2(4.3, 8.1);
      amp *= 0.5;
    }
    return clamp((shape - 0.325 - billow * 0.2) * 3.8, 0.0, 1.0);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Three-stop smooth atmospheric vertical gradient (tuned for 0..28 deg camera elevation)
    float lowMix = smoothstep(0.0, 0.16, h);
    float highMix = smoothstep(0.12, 0.56, h);
    vec3 sky = mix(uHorizon, uMidSky, lowMix);
    sky = mix(sky, uZenith, highMix);

    // Subtle below-horizon ground haze bounce
    if (dir.y < 0.0) {
      sky = mix(uHorizon, uHorizon * 0.72, clamp(-dir.y * 5.0, 0.0, 1.0));
    }

    // Mie-like atmospheric scattering halo & crisp solar disc
    vec3 sunD = normalize(uSunDir);
    float sunDot = max(dot(dir, sunD), 0.0);
    float horizonWarmth = pow(1.0 - h, 3.2) * pow(sunDot, 1.8);
    sky += uSunGlow * horizonWarmth * 0.55;

    float broadHalo = pow(sunDot, 8.0) * 0.36;
    float tightGlow = pow(sunDot, 72.0) * 0.72;
    float disc = smoothstep(0.9984, 0.9995, sunDot) * 2.5;
    sky += uSunGlow * broadHalo + uSunColor * (tightGlow + disc);

    // Cumulus with flat bases and billowed tops, drawn on a cloud layer overhead
    if (dir.y > 0.015) {
      vec2 p = dir.xz / (dir.y + 0.11) * 0.62 + vec2(uTime * 0.004, uTime * 0.002) + vec2(3.1, -0.6);
      vec2 toSun = normalize(sunD.xz + vec2(0.0001)) * 0.09;
      float here = cloudDensity(p);
      float sunward = cloudDensity(p + toSun);
      float alpha = smoothstep(0.02, 0.30, here);
      alpha *= smoothstep(0.015, 0.09, dir.y);
      // Thick parts and sides facing away from the sun turn grey-blue; thin edges glow
      float lit = clamp(0.92 - here * 0.55 + (here - sunward) * 1.6, 0.0, 1.0);
      vec3 cloudCol = mix(mix(uCloudShadow, uCloudLight, 0.35), uCloudLight, lit);
      cloudCol += uSunGlow * pow(sunDot, 12.0) * (1.0 - here) * 0.5;
      cloudCol = mix(cloudCol, mix(uHorizon, uCloudLight, 0.4), 0.5 * (1.0 - smoothstep(0.02, 0.2, dir.y)));
      sky = mix(sky, cloudCol, alpha * 0.94);

      // High thin cirrus
      float streak = fbm(p * vec2(0.45, 1.5) + vec2(9.0, 2.0));
      sky = mix(sky, uCloudLight, smoothstep(0.52, 0.85, streak) * 0.22 * (1.0 - alpha) * smoothstep(0.1, 0.3, dir.y));
    }

    // Humid tropical air: never a pure, saturated blue
    sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.82);

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function createSkyDome(Three: typeof THREE): SkySystem {
  const geom = new Three.SphereGeometry(36000, 40, 24)
  const uniforms = {
    uZenith: { value: new Three.Color('#155BB5') },
    uMidSky: { value: new Three.Color('#4498E2') },
    uHorizon: { value: new Three.Color('#CBE6FA') },
    uSunDir: { value: new Three.Vector3(0.8, 0.5, 0.1).normalize() },
    uSunColor: { value: new Three.Color('#FFF0C9') },
    uSunGlow: { value: new Three.Color('#FFF4CE') },
    uCloudLight: { value: new Three.Color('#FFFDF5') },
    uCloudShadow: { value: new Three.Color('#7EA5CC') },
    uTime: { value: 0 },
  }

  const mat = new Three.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    uniforms,
    side: Three.BackSide,
    depthWrite: false,
    fog: false,
  })

  const mesh = new Three.Mesh(geom, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 30 // last, so hidden sky is never worked out

  return {
    mesh,
    update(palette, sunDirThree, timeSec) {
      uniforms.uZenith.value.set(palette.zenith)
      uniforms.uMidSky.value.set(palette.midSky)
      uniforms.uHorizon.value.set(palette.horizon)
      uniforms.uSunColor.value.set(palette.sunColor)
      uniforms.uSunGlow.value.set(palette.sunGlow)
      uniforms.uCloudLight.value.set(palette.cloudLight)
      uniforms.uCloudShadow.value.set(palette.cloudShadow)
      uniforms.uSunDir.value
        .set(sunDirThree[0], Math.max(0.03, sunDirThree[1]), sunDirThree[2])
        .normalize()
      uniforms.uTime.value = timeSec
    },
    dispose() {
      geom.dispose()
      mat.dispose()
    },
  }
}
