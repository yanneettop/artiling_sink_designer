import {
  Color, DoubleSide, FloatType, HalfFloatType, MeshBasicMaterial, NearestFilter, NoBlending, ShaderMaterial, Vector2, WebGLRenderTarget,
  type Camera, type Material, type Mesh, type Scene, type Texture, type WebGLRenderer,
} from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/** Floor for albedo when dividing it out, so near-black surfaces do not amplify noise. */
const ALBEDO_FLOOR = .04
/** Upper bound for demodulated lighting; well above the brightest lit glaze in the studio scene. */
const FIREFLY_CLAMP = '8.0'

const FILTER_FRAGMENT = /* glsl */`
  uniform sampler2D colorMap;
  uniform sampler2D albedoMap;
  uniform sampler2D normalDepthMap;
  uniform vec2 texel;
  uniform float stepWidth;
  uniform float colorPhi;
  uniform bool demodulate;
  uniform bool remodulate;
  varying vec2 vUv;

  vec3 lighting(vec2 uv) {
    vec3 c = texture2D(colorMap, uv).rgb;
    // Clamp rare very bright samples (fireflies) before they are spread by the filter.
    return demodulate ? min(c / max(texture2D(albedoMap, uv).rgb, vec3(${ALBEDO_FLOOR})), vec3(${FIREFLY_CLAMP})) : c;
  }
  float kernel(int i) { return i == 0 ? .375 : (i == 1 ? .25 : .0625); }

  void main() {
    vec4 nd0 = texture2D(normalDepthMap, vUv);
    vec3 c0 = lighting(vUv);
    vec3 t0 = c0 / (1. + c0);
    vec3 sum = c0 * .140625;
    float weights = .140625;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      if (x == 0 && y == 0) continue;
      vec2 uv = vUv + vec2(float(x), float(y)) * texel * stepWidth;
      vec4 nd = texture2D(normalDepthMap, uv);
      vec3 c = lighting(uv);
      vec3 dt = c / (1. + c) - t0;
      float w = kernel(x < 0 ? -x : x) * kernel(y < 0 ? -y : y)
        * pow(max(dot(nd0.xyz, nd.xyz), 0.), 32.)
        * exp(-abs(nd.w - nd0.w) / (.01 * nd0.w * stepWidth + .001))
        * exp(-dot(dt, dt) / colorPhi);
      sum += c * w;
      weights += w;
    }
    vec3 result = sum / weights;
    if (remodulate) result *= max(texture2D(albedoMap, vUv).rgb, vec3(${ALBEDO_FLOOR}));
    gl_FragColor = vec4(result, 1.);
  }
`

const QUAD_VERTEX = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`

/**
 * Guided à-trous denoiser for the path-traced photo render. Noise-free raster guides
 * (albedo, view normal and depth) let it smooth only the lighting: the image is divided
 * by albedo, filtered without crossing geometric edges, then multiplied back by the sharp
 * albedo, so slab veining and joints stay crisp while the sampling noise goes.
 */
export class GuidedDenoiser {
  private albedo = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthBuffer: true })
  private normalDepth = new WebGLRenderTarget(1, 1, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: true })
  private ping = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false })
  private pong = this.ping.clone()
  readonly output = this.ping.clone()
  private albedoMaterials = new Map<Material, MeshBasicMaterial>()
  private normalDepthMaterial = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vNormalView;
      varying float vDepth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        vDepth = -mv.z;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vNormalView;
      varying float vDepth;
      void main() { vec3 n = normalize(vNormalView); gl_FragColor = vec4(gl_FrontFacing ? n : -n, vDepth); }`,
  })
  private filter = new ShaderMaterial({
    blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: {
      colorMap: { value: null }, albedoMap: { value: null }, normalDepthMap: { value: null }, texel: { value: new Vector2() },
      stepWidth: { value: 1 }, colorPhi: { value: 1 }, demodulate: { value: false }, remodulate: { value: false },
    },
    vertexShader: QUAD_VERTEX,
    fragmentShader: FILTER_FRAGMENT,
  })
  private quad = new FullScreenQuad(this.filter)
  private guidesValid = false
  private clearColor = new Color()

  /** Call when the camera or the scene changed so the guides are redrawn with the next image. */
  invalidate() { this.guidesValid = false }

  private albedoFor(material: Material) {
    let basic = this.albedoMaterials.get(material)
    if (!basic) {
      const source = material as Material & { map?: Texture | null; color?: Color }
      basic = new MeshBasicMaterial({ map: source.map ?? null, color: source.color ?? new Color(1, 1, 1), side: material.side })
      this.albedoMaterials.set(material, basic)
    }
    return basic
  }

  private renderGuides(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number) {
    for (const target of [this.albedo, this.normalDepth, this.ping, this.pong, this.output]) {
      if (target.width !== width || target.height !== height) target.setSize(width, height)
    }
    const background = scene.background, override = scene.overrideMaterial
    const shadows = renderer.shadowMap.autoUpdate, clearAlpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    scene.background = null
    renderer.shadowMap.autoUpdate = false
    renderer.setClearColor(0x000000, 0)

    const swapped: [Mesh, Material | Material[]][] = []
    scene.traverseVisible((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      swapped.push([mesh, mesh.material])
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.albedoFor(m)) : this.albedoFor(mesh.material)
    })
    renderer.setRenderTarget(this.albedo)
    renderer.clear()
    renderer.render(scene, camera)
    for (const [mesh, material] of swapped) mesh.material = material

    scene.overrideMaterial = this.normalDepthMaterial
    renderer.setRenderTarget(this.normalDepth)
    renderer.clear()
    renderer.render(scene, camera)

    scene.overrideMaterial = override
    scene.background = background
    renderer.shadowMap.autoUpdate = shadows
    renderer.setClearColor(this.clearColor, clearAlpha)
    this.guidesValid = true
  }

  /** Denoises `source` (linear HDR, `width` × `height`) into `output`. Fewer, gentler passes as samples grow. */
  render(renderer: WebGLRenderer, scene: Scene, camera: Camera, source: Texture, width: number, height: number, samples: number) {
    const previous = renderer.getRenderTarget()
    if (!this.guidesValid || this.output.width !== width || this.output.height !== height) this.renderGuides(renderer, scene, camera, width, height)
    // Texture comes back from the sharp albedo, so the lighting can be smoothed firmly even late on.
    const passes = samples < 24 ? 5 : samples < 80 ? 4 : 3
    const sigma = 3 / Math.sqrt(Math.max(1, samples))
    const u = this.filter.uniforms
    u.albedoMap.value = this.albedo.texture
    u.normalDepthMap.value = this.normalDepth.texture
    u.texel.value.set(1 / width, 1 / height)
    let input = source
    for (let i = 0; i < passes; i++) {
      const last = i === passes - 1
      const target = last ? this.output : i % 2 ? this.pong : this.ping
      u.colorMap.value = input
      u.stepWidth.value = 2 ** i
      u.colorPhi.value = sigma * sigma * .5 ** i
      u.demodulate.value = i === 0
      u.remodulate.value = last
      renderer.setRenderTarget(target)
      this.quad.render(renderer)
      input = target.texture
    }
    renderer.setRenderTarget(previous)
    return this.output.texture
  }

  dispose() {
    for (const target of [this.albedo, this.normalDepth, this.ping, this.pong, this.output]) target.dispose()
    for (const material of this.albedoMaterials.values()) material.dispose()
    this.normalDepthMaterial.dispose()
    this.filter.dispose()
    this.quad.dispose()
  }
}
