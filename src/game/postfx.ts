import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Shared depth capture target.
 * Rendering the scene into an RT with a depthTexture attached writes depth automatically.
 */
export function createDepthTarget(w: number, h: number) {
  const targetW = Math.max(2, Math.floor(w / 2)); // half-resolution depth is plenty for subtle effects
  const targetH = Math.max(2, Math.floor(h / 2));
  const rt = new THREE.WebGLRenderTarget(targetW, targetH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthTexture: new THREE.DepthTexture(targetW, targetH),
  });
  return rt;
}

/**
 * Full-screen post pass: depth-of-field + ray-marched soft shadows / ambient occlusion.
 *
 * The depth target is rendered once per frame by the engine (the same target is
 * reused across passes). The pass samples it with screen-space ray marching:
 * each pixel marches rays along the view direction to find occlusion, giving
 * soft shadows and contact-like ambient occlusion — a real-time, software-rendered
 * ray-traced effect (no hardware RT required).
 */
export class VisionPass extends Pass {
  public depthRT: THREE.WebGLRenderTarget;
  private fsQuad: FullScreenQuad;
  private material: THREE.ShaderMaterial;

  constructor(depthRT: THREE.WebGLRenderTarget) {
    super();
    this.depthRT = depthRT;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthRT.depthTexture },
        cameraNear: { value: 0.1 },
        cameraFar: { value: 900 },
        focus: { value: 30 },            // focus distance (world units)
        aperture: { value: 0.0009 },     // DOF strength
        maxBlur: { value: 0.010 },       // max DOF blur radius (screen uv)
        aoStrength: { value: 0.85 },     // ray-marched ambient occlusion strength
        shadowStrength: { value: 0.75 }, // directional ray-marched soft-shadow strength
        uIntensity: { value: 1.0 },      // overall effect intensity (0 = off)
        uTime: { value: 0 },
        uBlurScale: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform float cameraNear;
        uniform float cameraFar;
        uniform float focus;
        uniform float aperture;
        uniform float maxBlur;
        uniform float aoStrength;
        uniform float shadowStrength;
        uniform float uIntensity;
        uniform float uTime;
        uniform float uBlurScale;
        varying vec2 vUv;

        float normalizedEyeZ(float d) {
          // sample depth (0 = near, 1 = far) -> view distance (world units)
          // exact perspective mapping using near/far
          return (cameraNear * cameraFar) / (cameraFar - d * (cameraFar - cameraNear));
        }

        float sampleDepth(vec2 uv) {
          return texture2D(tDepth, uv).r;
        }

        void main() {
          if (uIntensity < 0.01) {
            gl_FragColor = texture2D(tDiffuse, vUv);
            return;
          }

          vec3 color = texture2D(tDiffuse, vUv).rgb;
          float d = sampleDepth(vUv);
          float viewDist = normalizedEyeZ(d);
          float focusDelta = abs(viewDist - focus) / max(focus, 0.001);

          // ---------------- DOF (full-screen, depth-based) ----------------
          float blurR = clamp(focusDelta * aperture * 8.0, 0.0, 1.0) * maxBlur * uBlurScale;
          vec3 dofColor = color;
          if (blurR > 0.0005) {
            vec2 center = vUv;
            vec3 acc = vec3(0.0);
            float wsum = 0.0;
            // poisson-ish 12-tap disc sampling
            vec2 offsets[12];
            offsets[0] = vec2( 0.000,  1.000); offsets[1] = vec2( 0.500,  0.500); offsets[2] = vec2( 1.000,  0.000);
            offsets[3] = vec2( 0.500, -0.500); offsets[4] = vec2( 0.000, -1.000); offsets[5] = vec2(-0.500, -0.500);
            offsets[6] = vec2(-1.000,  0.000); offsets[7] = vec2(-0.500,  0.500); offsets[8] = vec2( 0.309,  0.951);
            offsets[9] = vec2(-0.309,  0.951); offsets[10] = vec2( 0.951, -0.309); offsets[11] = vec2(-0.951, -0.309);
            acc += color * 1.5;
            wsum += 1.5;
            for (int i = 0; i < 12; i++) {
              vec2 uv = center + offsets[i] * blurR;
              float tapD = sampleDepth(uv);
              float tapDist = normalizedEyeZ(tapD);
              // avoid bleeding in nearer geometry's color into farer areas
              float weight = (abs(tapDist - focus) < focus * 2.0) ? 1.0 : 0.35;
              acc += texture2D(tDiffuse, uv).rgb * weight;
              wsum += weight;
            }
            dofColor = acc / max(wsum, 0.0001);
          }
          color = mix(color, dofColor, 0.85);

          // ---------------- ray-marched soft shadow / ambient occlusion ----------------
          // screen-space: ray dir = view ray ≈ screen-space offset toward the light
          // (we bias offsets slightly upward so it reads as occlusion toward the sun)
          float radius = clamp(viewDist * 0.045, 0.006, 0.14);
          float occ = 0.0;
          for (int i = 0; i < 8; i++) {
            float a = (float(i) / 8.0) * 6.2831853;
            vec2 off = vec2(cos(a), sin(a) * 0.55 + 0.25) * radius;
            vec2 uv2 = clamp(vUv + off, vec2(0.002), vec2(0.998));
            float sampleDist = normalizedEyeZ(sampleDepth(uv2));
            // occludes when it is significantly closer to us (within viewDist band)
            float m = step(sampleDist, viewDist * 0.92);
            occ += m * 0.5;
          }
          float ambient = 1.0 - clamp(occ / 3.0, 0.0, 1.0) * aoStrength;

          // directional soft shadow: one ray along the sun-ish axis
          float shadow = 1.0;
          float front = 0.0;
          for (int i = 1; i <= 4; i++) {
            float t = float(i) / 4.0;
            vec2 off = vec2(0.15, 0.22) * radius * t; // biased toward sun (down-left sun)
            vec2 uv3 = clamp(vUv + off, vec2(0.002), vec2(0.998));
            float dist = normalizedEyeZ(sampleDepth(uv3));
            if (dist < viewDist * 0.985) front += 0.35;
          }
          shadow = 1.0 - clamp(front, 0.0, 1.0) * shadowStrength;

          color *= ambient * shadow;

          // grain / broadcast tint
          float grain = fract(sin(dot(vUv * 180.0 + uTime * 60.0, vec2(12.9898, 78.233))) * 43758.5453);
          color += (grain - 0.5) * 0.018;
          color = pow(color, vec3(1.05));

          // ease back if effect is weak
          color = mix(texture2D(tDiffuse, vUv).rgb, color, uIntensity);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });

    this.fsQuad = new FullScreenQuad(this.material);
    this.needsSwap = true;
  }

  setSize() { /* nothing (fullscreen) */ }

  setDepthRT(rt: THREE.WebGLRenderTarget) {
    this.depthRT = rt;
    this.material.uniforms.tDepth.value = rt.depthTexture;
  }

  setFocus(focus: number) { this.material.uniforms.focus.value = focus; }
  setAperture(aperture: number) { this.material.uniforms.aperture.value = aperture; }
  setMaxBlur(maxBlur: number) { this.material.uniforms.maxBlur.value = maxBlur; }
  setIntensity(v: number) { this.material.uniforms.uIntensity.value = v; }
  setAoStrength(v: number) { this.material.uniforms.aoStrength.value = v; }
  setShadowStrength(v: number) { this.material.uniforms.shadowStrength.value = v; }
  setBlurScale(v: number) { this.material.uniforms.uBlurScale.value = v; }
  setNearFar(near: number, far: number) {
    this.material.uniforms.cameraNear.value = near;
    this.material.uniforms.cameraFar.value = far;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.uTime.value = performance.now() / 1000;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
