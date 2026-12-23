import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useLoader, useThree, type ThreeEvent } from '@react-three/fiber'
import { Edges, Environment, Grid, Line, OrbitControls } from '@react-three/drei'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CubicBezierCurve3, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, MeshPhysicalMaterial, MeshStandardMaterial, Vector3,
  NeutralToneMapping, Path, PCFShadowMap, RepeatWrapping, SRGBColorSpace, Shape, TextureLoader, VSMShadowMap, Vector2,
  type Camera, type Group, type Light, type Material, type Mesh, type Scene, type SpotLight, type Texture,
} from 'three'
import { EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode, type EffectComposer as EffectComposerImpl } from 'postprocessing'
import { WebGLPathTracer } from 'three-gpu-pathtracer'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { describeFall, type SinkGeometry } from '../lib/sinkGeometry'
import { makeGrainTexture } from './previewTextures'
import { GuidedDenoiser } from './photoDenoise'
import { DrawingOverlay3D } from './DrawingOverlay3D'

type Vec3 = [number, number, number]
type ViewPreset = 'perspective' | 'front' | 'top' | 'side'
/** Realistic = fast raster; Photo = the same scene path traced while the camera is still. */
type RenderMode = 'realistic' | 'photo' | 'technical' | 'drawing'
const RENDER_MODES: RenderMode[] = ['realistic', 'photo', 'technical', 'drawing']
const MODE_KEY = 'artiling-3d-mode'
/** Path-traced samples per pixel before the photo render stops refining. */
const PHOTO_SAMPLES = 192
/** GPU time spent tracing per frame; keeps orbiting responsive while the photo refines. */
const TRACE_BUDGET_MS = 30
/** How often the refining photo is denoised and redrawn once it has faded in. */
const PRESENT_MS = 350

const SCALE = 1 / 200
/** Visual only: height of the sink rim above the floor used to place the room. */
const RIM_HEIGHT_MM = 860
/** World size of one procedural texture tile (2.4 m), so typical sinks show no repeat. */
const TEXTURE_TILE = 2400 * SCALE
/** Visual only: each slab photo is mapped to a full 3200 × 1600 mm slab so vein scale is true to life. */
const SLAB_MM = { width: 3200, height: 1600 }

/** Slab photographs from the Artiling tile library (public/slabs). */
const SLAB_SURFACES = {
  Statuario: { url: '/slabs/statuario-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Calacatta Gold': { url: '/slabs/calacatta-gold.webp', group: 'White marble' },
  'Calacatta Macchia': { url: '/slabs/calacatta-macchia-marble-effect-porcelain-slab.webp', group: 'White marble' },
  Arabescato: { url: '/slabs/arabescato-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Bianco Carrara': { url: '/slabs/bianco-carrara-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Invisible White': { url: '/slabs/invisible-white-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Lux Viola': { url: '/slabs/lux-viola-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Calacatta Viola': { url: '/slabs/calacatta-viola-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Breccia Capraia': { url: '/slabs/breccia-capraia-marble-effect-porcelain-slab.webp', group: 'White marble' },
  'Taj Mahal': { url: '/slabs/taj-mahal-quartzite-effect-porcelain-slab.webp', group: 'Warm stone' },
  Patagonia: { url: '/slabs/patagonia-quartzite-effect-porcelain-slab.webp', group: 'Warm stone' },
  'Ivory Limestone': { url: '/slabs/ivory-limestone.webp', group: 'Warm stone' },
  'Classic Travertine': { url: '/slabs/classic-travertine.webp', group: 'Warm stone' },
  'Silver Travertine': { url: '/slabs/silver-travertine.webp', group: 'Warm stone' },
  Terrazzo: { url: '/slabs/terrazzo.webp', group: 'Warm stone' },
  'Ceppo di Gre': { url: '/slabs/ceppo-di-gre.webp', group: 'Grey & concrete' },
  'Pietra Grey': { url: '/slabs/pietra-grey.webp', group: 'Grey & concrete' },
  'Warm Concrete': { url: '/slabs/warm-concrete.webp', group: 'Grey & concrete' },
  'Fior di Bosco': { url: '/slabs/fior-di-bosco-marble-effect-porcelain-slab.webp', group: 'Dark' },
  'Marron Imperial': { url: '/slabs/marron-imperial-marble-effect-porcelain-slab.webp', group: 'Dark' },
  'Nero Marquina': { url: '/slabs/nero-marquina.webp', group: 'Dark' },
  'Sahara Noir': { url: '/slabs/sahara-noir-marble-effect-porcelain-slab.webp', group: 'Dark' },
  'Antique Black': { url: '/slabs/antique-black-gemstone-effect-porcelain-slab.webp', group: 'Dark' },
  'Blue Onyx': { url: '/slabs/blue-onyx.webp', group: 'Colour' },
  'Green Onyx': { url: '/slabs/green-onyx.webp', group: 'Colour' },
  'Verde Alpi': { url: '/slabs/verde-alpi-marble-effect-porcelain-slab.webp', group: 'Colour' },
  'Rosso Levanto': { url: '/slabs/rosso-levanto-marble-effect-porcelain-slab.webp', group: 'Colour' },
} as const
const SURFACE_GROUPS = ['White marble', 'Warm stone', 'Grey & concrete', 'Dark', 'Colour'] as const
const PLAIN_WHITE = { base: '#ebe6de', vein: '', veins: 0, cloud: 0.035 }
type SurfaceName = keyof typeof SLAB_SURFACES | 'Plain white'
const SURFACE_NAMES = [...Object.keys(SLAB_SURFACES), 'Plain white'] as SurfaceName[]
const SURFACE_KEY = 'artiling-3d-surface'

const technicalPorcelain = '#dedbd4'
const technicalSide = '#c9c5bd'

function seeded(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Procedural porcelain slab texture. Deterministic per surface so renders are repeatable. */
function makeSurfaceTexture(spec: { base: string; vein: string; veins: number; cloud: number }): CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const rand = seeded(spec.base.length * 7919 + spec.veins * 31 + 17)
  ctx.fillStyle = spec.base
  ctx.fillRect(0, 0, size, size)
  // Soft clouding
  for (let i = 0; i < 260; i++) {
    const x = rand() * size, y = rand() * size, r = 60 + rand() * 260
    const light = rand() > 0.5
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
    gradient.addColorStop(0, light ? `rgba(255,255,255,${spec.cloud})` : `rgba(90,80,70,${spec.cloud * 0.7})`)
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // Veins: meandering strokes, a wide soft pass under a fine sharp pass
  for (let v = 0; v < spec.veins; v++) {
    const points: [number, number][] = []
    let x = -50, y = rand() * size, angle = (rand() - 0.5) * 0.9
    while (x < size + 50) {
      points.push([x, y])
      angle += (rand() - 0.5) * 0.35
      angle = Math.max(-0.9, Math.min(0.9, angle))
      x += 10 + rand() * 7
      y += Math.sin(angle) * 12
    }
    const major = v < Math.ceil(spec.veins / 3)
    for (const [width, alpha, blur] of [[major ? 18 : 7, 0.14, 6], [major ? 3.4 : 1.4, major ? 0.8 : 0.5, 0.5]] as const) {
      ctx.save()
      ctx.filter = `blur(${blur}px)`
      ctx.strokeStyle = `rgba(${spec.vein},${alpha})`
      ctx.lineWidth = width
      ctx.lineJoin = ctx.lineCap = 'round'
      ctx.beginPath()
      points.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))
      ctx.stroke()
      ctx.restore()
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  return texture
}

/**
 * UVs are world coordinates (1 unit = 200 mm); each texture's repeat converts
 * them to its own physical size, centred on the sink.
 *
 * Box-project UVs in world space so the slab pattern runs continuously across
 * mitred pieces instead of being stretched onto each face.
 */
function applyWorldUVs(geometry: BufferGeometry, offset: Vec3) {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const uv = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + offset[0], y = position.getY(i) + offset[1], z = position.getZ(i) + offset[2]
    const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i)), nz = Math.abs(normal.getZ(i))
    // Unfold the vertical cuts from the deck plane so veins meet at the mitre.
    const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz
      ? [x - Math.sign(normal.getX(i)) * y, z]
      : [x, z - Math.sign(normal.getZ(i)) * y]
    uv[i * 2] = u
    uv[i * 2 + 1] = v
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
}

function Box({ size, position, material, edges = false }: { size: Vec3; position: Vec3; material: Material; edges?: boolean }) {
  const easeEdges = material instanceof MeshPhysicalMaterial && size.every(n => n > 0)
  const key = [...size, ...position].map((n) => n.toFixed(5)).join(',') + easeEdges
  const geometry = useMemo(() => {
    const geo = easeEdges ? new RoundedBoxGeometry(...size, 1, 0.9 * SCALE) : new BoxGeometry(...size)
    applyWorldUVs(geo, position)
    return geo
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} position={position} material={material} castShadow receiveShadow>
    {edges && <Edges threshold={15} color="#595a55" />}
  </mesh>
}

const solidIndices = [
  0, 2, 1, 0, 3, 2,
  4, 5, 6, 4, 6, 7,
  0, 5, 4, 0, 1, 5,
  1, 6, 5, 1, 2, 6,
  2, 7, 6, 2, 3, 7,
  3, 4, 7, 3, 0, 4,
]

function SolidMesh({ vertices, material, edges = false }: { vertices: number[]; material: Material; edges?: boolean }) {
  const geometry = useMemo(() => {
    const indexed = new BufferGeometry()
    indexed.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    indexed.setIndex(solidIndices)
    const result = indexed.toNonIndexed()
    indexed.dispose()
    result.computeVertexNormals()
    applyWorldUVs(result, [0, 0, 0])
    return result
  }, [vertices])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={material} castShadow receiveShadow>
    {edges && <Edges threshold={10} color="#595a55" />}
  </mesh>
}

/**
 * Basin floor that falls from all four walls to a drain: four flat facets
 * meeting at the drain, so the valley lines read like a wet-room tray.
 */
function FunnelFloor({ x0, x1, z0, z1, wallY, drain, thickness, material, edges }: { x0: number; x1: number; z0: number; z1: number; wallY: number; drain: Vec3; thickness: number; material: Material; edges: boolean }) {
  const key = [x0, x1, z0, z1, wallY, ...drain, thickness].map((n) => n.toFixed(5)).join(',')
  const geometry = useMemo(() => {
    const top = [[x0, wallY, z0], [x1, wallY, z0], [x1, wallY, z1], [x0, wallY, z1]]
    const apex = drain
    const below = (p: number[]) => [p[0], p[1] - thickness, p[2]]
    const positions: number[] = []
    for (let i = 0; i < 4; i++) {
      const a = top[i], b = top[(i + 1) % 4]
      positions.push(...a, ...apex, ...b) // upper facet, normal up
      positions.push(...below(a), ...below(b), ...below(apex)) // underside
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geo.computeVertexNormals()
    applyWorldUVs(geo, [0, 0, 0])
    return geo
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={material} castShadow receiveShadow>
    {edges && <Edges threshold={1} color="#73746e" />}
  </mesh>
}

/**
 * One-piece top deck with the basin opening(s) cut out, so the rim reads as a
 * single mitred slab rather than four separate strips.
 */
function DeckSlab({ width, depth, thickness, holes, material, edges }: { width: number; depth: number; thickness: number; holes: { x0: number; x1: number; z0: number; z1: number }[]; material: Material; edges: boolean }) {
  const key = [width, depth, thickness, ...holes.flatMap((h) => [h.x0, h.x1, h.z0, h.z1])].map((n) => n.toFixed(5)).join(',')
  const geometry = useMemo(() => {
    // Shape y is world -z; the extrusion becomes world y after rotating onto the deck plane.
    const shape = new Shape()
    shape.moveTo(-width / 2, -depth / 2); shape.lineTo(width / 2, -depth / 2); shape.lineTo(width / 2, depth / 2); shape.lineTo(-width / 2, depth / 2); shape.closePath()
    for (const h of holes) {
      const hole = new Path()
      hole.moveTo(h.x0, -h.z1); hole.lineTo(h.x0, -h.z0); hole.lineTo(h.x1, -h.z0); hole.lineTo(h.x1, -h.z1); hole.closePath()
      shape.holes.push(hole)
    }
    const bevel = edges ? 0 : Math.min(1.3 * SCALE, thickness / 4)
    const geo = new ExtrudeGeometry(shape, { depth: thickness - 2 * bevel, bevelEnabled: bevel > 0,
      bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 })
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, -thickness + bevel, 0)
    geo.computeVertexNormals()
    applyWorldUVs(geo, [0, 0, 0])
    return geo
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, edges])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={material} castShadow receiveShadow>
    {edges && <Edges threshold={15} color="#595a55" />}
  </mesh>
}

function CameraControls({ view, extent, targetY, wallToWall }: { view: { preset: ViewPreset }; extent: number; targetY: number; wallToWall: boolean }) {
  const { camera, invalidate, size } = useThree()
  const controls = useRef<OrbitControlsImpl>(null)
  // Portrait viewports need the camera further back to fit the sink's width.
  const fit = Math.max(1, 1.3 / Math.max(.1, size.width / Math.max(1, size.height)))
  useEffect(() => {
    const r = extent * fit * 1.12
    const positions: Record<ViewPreset, Vec3> = {
      perspective: [r * (wallToWall ? .12 : .96), targetY + r * 1.09, r * 1.63],
      front: [0, targetY, r * 2.35],
      top: [0, targetY + r * 2.4, .001],
      side: [r * 2.35, targetY, 0],
    }
    const orbit = controls.current
    if (orbit) {
      orbit.enableDamping = false
      orbit.update()
      orbit.enableDamping = true
      orbit.target.set(0, targetY, 0)
    }
    camera.position.set(...positions[view.preset])
    camera.lookAt(0, targetY, 0)
    orbit?.update()
    invalidate()
  }, [camera, extent, fit, view, targetY, invalidate, wallToWall])
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={.08} minDistance={extent * .45} maxDistance={extent * 4 * fit} />
}

interface Materials { porcelain: Material; side: Material; metal: Material; shadowGap: Material; carcass: Material }

function scaleTexture(texture: Texture, widthUnits: number, heightUnits: number) {
  texture.repeat.set(1 / widthUnits, 1 / heightUnits)
  texture.offset.set(.5, .5)
  texture.needsUpdate = true
  return texture
}

/**
 * Stacks the slab photo over a vertically mirrored copy. Plain repeat wrapping of the
 * result tiles like mirrored wrapping, which the path tracer cannot sample, so veins
 * stay continuous down tall vanity fronts in both renderers. 1774 × 887 slabs become
 * 1774 × 1774, which packs into the path tracer's 2048² texture array without loss.
 */
function mirroredSlabTexture(image: CanvasImageSource & { width: number; height: number }) {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height * 2
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, image.height) // bottom half as photographed (v 0–0.5 after flipY)
  ctx.save()
  ctx.translate(0, image.height)
  ctx.scale(1, -1)
  ctx.drawImage(image, 0, 0) // top half mirrored, meeting the photo edge-to-edge
  ctx.restore()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  // Covers 3200 × 3200 mm; v offset .25 centres the sink on the photographed half as before.
  texture.repeat.set(1 / (SLAB_MM.width * SCALE), 1 / (SLAB_MM.height * 2 * SCALE))
  texture.offset.set(.5, .25)
  return texture
}

/** Loads the selected slab photo, falling back to a plain procedural surface while it loads. */
function useSurfaceTexture(active: boolean, surface: SurfaceName): Texture | null {
  const plain = useMemo(() => active ? scaleTexture(makeSurfaceTexture(PLAIN_WHITE), TEXTURE_TILE, TEXTURE_TILE) : null, [active])
  const [photo, setPhoto] = useState<{ name: SurfaceName; texture: Texture } | null>(null)
  useEffect(() => {
    if (!active || surface === 'Plain white') return
    let cancelled = false
    new TextureLoader().load(SLAB_SURFACES[surface].url, (loaded) => {
      const image = loaded.image as HTMLImageElement
      loaded.dispose()
      if (cancelled) return
      setPhoto({ name: surface, texture: mirroredSlabTexture(image) })
    })
    return () => { cancelled = true }
  }, [active, surface])
  useEffect(() => () => photo?.texture.dispose(), [photo])
  useEffect(() => () => plain?.dispose(), [plain])
  if (!active) return null
  return photo && photo.name === surface ? photo.texture : plain
}

function useMaterials(technical: boolean, photo: boolean, surface: SurfaceName, finish: string): Materials {
  const texture = useSurfaceTexture(!technical, surface)
  // The raster glaze grain is sub-pixel at viewing distance; the path tracer samples it without mipmaps,
  // where it only adds speckle, and ignores bump maps anyway.
  const grain = useMemo(() => technical || photo ? null : scaleTexture(makeGrainTexture(), 90 * SCALE, 90 * SCALE), [technical, photo])
  useEffect(() => () => grain?.dispose(), [grain])
  const materials = useMemo<Materials>(() => {
    const roughness = finish === 'Polished' ? .16 : finish === 'Textured' ? .82 : .5
    if (technical) {
      const porcelain = new MeshStandardMaterial({ color: technicalPorcelain, roughness: Math.max(.24, roughness), metalness: .02 })
      return {
        porcelain, side: new MeshStandardMaterial({ color: technicalSide, roughness: Math.max(.24, roughness), metalness: .02 }),
        metal: new MeshStandardMaterial({ color: '#8d8c88', roughness: .35, metalness: .6 }),
        shadowGap: new MeshStandardMaterial({ color: '#343531', roughness: .8 }),
        carcass: new MeshStandardMaterial({ color: '#343531', roughness: .8 }),
      }
    }
    const porcelain = new MeshPhysicalMaterial({
      map: texture, roughness, roughnessMap: grain, metalness: 0, ior: 1.52,
      bumpMap: grain, bumpScale: (finish === 'Polished' ? .008 : finish === 'Matt' ? .035 : .16) * SCALE,
      clearcoat: finish === 'Polished' ? .72 : finish === 'Matt' ? .12 : .035,
      clearcoatRoughness: finish === 'Polished' ? .095 : .45,
    })
    return {
      porcelain, side: porcelain,
      metal: new MeshStandardMaterial({ color: '#e1e4e6', roughness: .19, metalness: 1 }),
      shadowGap: new MeshStandardMaterial({ color: '#1d1d1b', roughness: 1 }),
      carcass: new MeshStandardMaterial({ color: '#b3aca1', roughness: .7 }),
    }
  }, [technical, texture, grain, finish])
  useEffect(() => () => { new Set(Object.values(materials)).forEach((m) => m.dispose()) }, [materials])
  return materials
}

/** Everything that, when changed, invalidates the path tracer's scene BVH, materials or lights. */
function sceneSignature(scene: Scene): number[] {
  const out: number[] = [scene.environment?.id ?? -1, scene.environmentIntensity ?? 1]
  scene.traverseVisible((object) => {
    const mesh = object as Mesh, light = object as Light
    if (!mesh.isMesh && !light.isLight) return
    out.push(object.id, ...object.matrixWorld.elements)
    if (mesh.isMesh) {
      out.push(mesh.geometry.id)
      // Material ids exist at runtime but are missing from the three typings.
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) out.push((m as Material & { id: number }).id, m.version)
    } else {
      out.push(light.intensity, light.color.r, light.color.g, light.color.b)
    }
  })
  return out
}

function cameraSignature(camera: Camera) {
  return [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements]
}

function sameNumbers(a: number[], b: number[]) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * Progressive path tracing of the realistic scene: true soft shadows, light bouncing
 * inside the basin and real reflections in glaze and chrome. While the camera or the
 * scene is moving it shows the post-processed raster frame, then fades into the path-
 * traced image and refines it until PHOTO_SAMPLES, after which the canvas stays idle.
 */
/** Public WebGLPathTracer members that its bundled typings omit. */
type Tracer = WebGLPathTracer & { getRenderTime(): number; readonly isCompiling: boolean; readonly _quad: { material: { opacity: number } } }

function PathTracer({ composer, status }: { composer: RefObject<EffectComposerImpl | null>; status: RefObject<HTMLDivElement | null> }) {
  const { gl, scene, camera, invalidate } = useThree()
  const state = useMemo(() => {
    const tracer = new WebGLPathTracer(gl) as Tracer
    // Small tiles keep each GPU submission short, so orbiting stays smooth while it refines.
    tracer.tiles.set(3, 3)
    tracer.bounces = 4
    // Blurs glossy paths after the first bounce: removes chrome caustic sparkles on the wall.
    tracer.filterGlossyFactor = 1
    tracer.multipleImportanceSampling = true
    tracer.minSamples = 4
    tracer.renderDelay = 150
    tracer.fadeDuration = 450
    tracer.textureSize.set(2048, 2048)
    return {
      tracer, denoiser: new GuidedDenoiser(), sync: new Float32Array(4), tilesPerFrame: 0, drawing: new Vector2(), presentedAt: 0, presentedSamples: 0,
      sceneSig: [] as number[], cameraSig: [] as number[], changedAt: 0, built: false, delta: 0, size: new Vector2(), applied: '', label: '',
    }
  }, [gl])

  useEffect(() => {
    const { tracer } = state
    // Fallback while the photo render is not ready: the same post-processed frame as Realistic mode.
    tracer.rasterizeSceneCallback = () => {
      const c = composer.current
      if (!c) { gl.render(scene, camera); return }
      gl.getSize(state.size)
      const key = `${state.size.x}x${state.size.y}@${gl.getPixelRatio()}`
      if (key !== state.applied) { c.setSize(state.size.x, state.size.y); state.applied = key }
      const autoClear = gl.autoClear
      gl.autoClear = true
      c.render(state.delta)
      gl.autoClear = autoClear
    }
    // Denoise the traced image, then let the library's quad upscale and composite it with its fade-in.
    // The composer turns renderer tone mapping off, so apply the same neutral curve here.
    const { denoiser } = state
    tracer.renderToCanvasCallback = (target, renderer, quad) => {
      const autoClear = renderer.autoClear, toneMapping = renderer.toneMapping
      const clean = denoiser.render(renderer, scene, camera, target.texture, target.width, target.height, tracer.samples)
      renderer.autoClear = false
      renderer.toneMapping = NeutralToneMapping
      ;(quad.material as Material & { map: Texture | null }).map = clean
      quad.render(renderer)
      renderer.autoClear = autoClear
      renderer.toneMapping = toneMapping
    }
    invalidate()
    const badge = status.current
    return () => {
      tracer.dispose()
      denoiser.dispose()
      if (badge) badge.hidden = true
    }
  }, [state, composer, gl, scene, camera, invalidate, status])

  const show = (label: string) => {
    if (label === state.label || !status.current) return
    state.label = label
    status.current.hidden = !label
    status.current.textContent = label
  }

  useFrame((_, delta) => {
    const { tracer } = state
    state.delta = delta
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    const now = performance.now()
    const sceneSig = sceneSignature(scene)
    if (!sameNumbers(sceneSig, state.sceneSig)) {
      state.sceneSig = sceneSig
      state.changedAt = now
      state.built = false
    }
    if (!state.built) {
      // Wait for drawers, the valve or loading textures to settle before rebuilding the BVH.
      if (now - state.changedAt < 250) {
        tracer.rasterizeSceneCallback(scene, camera)
        show('Photo render · waiting')
        invalidate()
        return
      }
      tracer.setScene(scene, camera)
      state.denoiser.invalidate()
      state.cameraSig = cameraSignature(camera)
      state.built = true
    }
    const cameraSig = cameraSignature(camera)
    if (!sameNumbers(cameraSig, state.cameraSig)) {
      state.cameraSig = cameraSig
      tracer.updateCamera()
      state.denoiser.invalidate()
    }
    // Trace at CSS-pixel resolution (capped near one megapixel); the denoised image is upscaled to the canvas.
    gl.getDrawingBufferSize(state.drawing)
    tracer.renderScale = Math.min(1, 1 / gl.getPixelRatio(), Math.sqrt(1e6 / Math.max(1, state.drawing.x * state.drawing.y)))

    // Denoising and compositing cost about as much GPU time as several tiles, so once the image has faded in
    // and has its first samples, refresh it a few times a second; the canvas keeps the last image between.
    const tracing = tracer.samples >= tracer.minSamples && !tracer.isCompiling
    const fading = tracer._quad.material.opacity < 1
    const present = !tracing || fading || tracer.samples < 16 || tracer.samples >= PHOTO_SAMPLES || now - state.presentedAt > PRESENT_MS
    // Present first so the fade-in advances by a whole frame's time (the library times it between calls).
    tracer.renderToCanvas = present
    tracer.renderSample()
    tracer.renderToCanvas = true
    if (present) {
      state.presentedAt = now
      state.presentedSamples = tracer.samples
    }

    // Each call traces one of nine tiles. Once the image is showing, add as many tiles per frame as fit the
    // GPU budget. One 1-pixel read-back per frame waits for the GPU (finish() does not in Chrome), so the
    // timing measures GPU work rather than frame pacing and never queues seconds of work at once.
    if (tracing) {
      const start = performance.now()
      // Frames that also denoise trace half as many tiles to stay near the budget, and do not adjust it.
      const planned = present ? state.tilesPerFrame >> 1 : state.tilesPerFrame
      let tiles = 0
      tracer.renderToCanvas = false
      for (; tiles < planned && tracer.samples < PHOTO_SAMPLES; tiles++) tracer.renderSample()
      tracer.renderToCanvas = true
      gl.readRenderTargetPixels(tracer.target, 0, 0, 1, 1, state.sync)
      // Add a tile while the frame fits the budget, back off quickly when it does not.
      const took = performance.now() - start
      if (!present && took < TRACE_BUDGET_MS * .8 && tiles === planned) state.tilesPerFrame = Math.min(40, state.tilesPerFrame + 1)
      else if (!present && took > TRACE_BUDGET_MS * 1.25) state.tilesPerFrame = Math.floor(state.tilesPerFrame * .6)
    }

    const samples = Math.floor(tracer.samples)
    // The GPU driver caches the compiled shader, so only the first photo render after an install waits long.
    if (tracer.isCompiling) show('Preparing photo render · first run can take ~30 s')
    else if (samples < PHOTO_SAMPLES) show(`Photo render · ${Math.round(100 * samples / PHOTO_SAMPLES)}%`)
    else if (state.presentedSamples < PHOTO_SAMPLES) show(`Photo render · 99%`)
    else show('Photo render · done')
    // Keep going until the finished image has been denoised and shown at full opacity.
    if (tracer.isCompiling || state.presentedSamples < PHOTO_SAMPLES || fading) invalidate()
  }, 1)

  return null
}

function Tap({ x, z, wall, spoutReach, metal }: { x: number; z: number; wall: boolean; spoutReach: number; metal: Material }) {
  const mm = (value: number) => value * SCALE
  const reach = wall ? spoutReach : mm(156)
  const outletY = wall ? mm(144) : mm(136)
  const bend = useMemo(() => new CubicBezierCurve3(
    new Vector3(0, outletY + mm(22), reach - mm(22)),
    new Vector3(0, outletY + mm(22), reach - mm(10)),
    new Vector3(0, outletY + mm(12), reach),
    new Vector3(0, outletY, reach),
  ), [outletY, reach])
  const pipeLength = reach - mm(22)
  const outlet = <>
    <mesh material={metal} rotation={[Math.PI / 2, 0, 0]} position={[0, outletY + mm(22), pipeLength / 2]} castShadow><cylinderGeometry args={[mm(11), mm(11), pipeLength, 40]} /></mesh>
    <mesh material={metal} castShadow><tubeGeometry args={[bend, 16, mm(11), 40, false]} /></mesh>
    <mesh material={metal} position={[0, outletY - mm(2), reach]}><cylinderGeometry args={[mm(11.25), mm(10.8), mm(4), 40]} /></mesh>
    <mesh position={[0, outletY - mm(4.1), reach]} rotation={[Math.PI / 2, 0, 0]}><circleGeometry args={[mm(8.7), 36]} /><meshStandardMaterial color="#393c3b" roughness={.66} /></mesh>
  </>
  if (wall) {
    return <group position={[x, 0, z]}>
      <mesh material={metal} rotation={[Math.PI / 2, 0, 0]} position={[0, outletY + mm(22), mm(3)]} castShadow><cylinderGeometry args={[mm(32), mm(32), mm(6), 48]} /></mesh>
      {outlet}
    </group>
  }
  const bodyH = mm(170)
  return <group position={[x, 0, z]}>
    <mesh material={metal} position={[0, mm(2), 0]} castShadow><cylinderGeometry args={[mm(21), mm(23), mm(4), 48]} /></mesh>
    <mesh material={metal} position={[0, bodyH / 2, 0]} castShadow><cylinderGeometry args={[mm(16), mm(18), bodyH, 36]} /></mesh>
    {outlet}
    <mesh material={metal} position={[0, bodyH + mm(5), 0]} castShadow><cylinderGeometry args={[mm(15.6), mm(15), mm(9), 48]} /></mesh>
    <mesh material={metal} position={[0, bodyH + mm(10), mm(18)]} rotation={[-.055, 0, 0]} castShadow><boxGeometry args={[mm(12), mm(5), mm(58)]} /></mesh>
  </group>
}

function TapHandle({ x, z, metal }: { x: number; z: number; metal: Material }) {
  const h = 70 * SCALE
  return <mesh material={metal} position={[x, h / 2, z]} castShadow><cylinderGeometry args={[14 * SCALE, 16 * SCALE, h, 32]} /></mesh>
}

function PushValve({ x, y, z, diameter, materials }: {
  x: number; y: number; z: number; diameter: number; materials: Materials
}) {
  const [open, setOpen] = useState(false)
  const radius = diameter * SCALE / 2
  const rim = Math.min(radius / 4, .7 * SCALE)
  const capGeometry = useMemo(() => {
    const geometry = new CylinderGeometry(radius - rim, radius - rim, 1.2 * SCALE, 48)
    // Sample the same slab coordinates as the lid, keeping the pattern fixed when the cap lifts.
    applyWorldUVs(geometry, [x, y, z])
    return geometry
  }, [radius, rim, x, y, z])
  useEffect(() => () => capGeometry.dispose(), [capGeometry])
  const lift = open ? 4 * SCALE : 0
  return <group position={[x, y, z]} onClick={event => {
    if (event.delta > 4) return
    event.stopPropagation()
    setOpen(value => !value)
  }}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .1 * SCALE, 0]} material={materials.shadowGap}>
      <ringGeometry args={[radius - rim * 1.5, radius, 48]} />
    </mesh>
    {open && <mesh position={[0, 1.75 * SCALE, 0]} material={materials.shadowGap}>
      <cylinderGeometry args={[radius - 2 * rim, radius - 2 * rim, 3.5 * SCALE, 48]} />
    </mesh>}
    <mesh position={[0, lift - .35 * SCALE, 0]} geometry={capGeometry} material={materials.porcelain} castShadow={open} receiveShadow />
  </group>
}

function SinkModel({ g, materials, technical }: { g: SinkGeometry; materials: Materials; technical: boolean }) {
  const d = g.design
  const { porcelain, side, metal, shadowGap } = materials
  const W = d.overallWidth * SCALE, D = d.overallDepth * SCALE, H = d.overallHeight * SCALE
  const T = Math.max(.035, d.porcelainThickness * SCALE)
  const leftRim = g.edgeLeft * SCALE, rightRim = g.edgeRight * SCALE
  const frontRim = g.edgeFront * SCALE, rearRim = g.edgeBack * SCALE
  const basinW = g.basinWidth * SCALE, basinD = g.basinDepth * SCALE
  const backZ = -D / 2, frontZ = D / 2
  const basinBackZ = backZ + rearRim, basinFrontZ = frontZ - frontRim
  const rearFloorY = -g.bowlDepthRear * SCALE
  const frontFloorY = -g.bowlDepthFront * SCALE
  const basinLeftX = -W / 2 + leftRim
  const basinRightX = W / 2 - rightRim
  // Concealed drain: the single fall ends flush with the lid; the open channel sits beneath it.
  const concealed = g.concealedDrain
  const lid = g.concealedLid
  const floorBackZ = basinFrontZ - g.slopeRun * SCALE
  const channelBottomY = -g.drainChannelBottom * SCALE
  // The enclosure base also forms the channel floor when the channel reaches it.
  const channelFloorThickness = Math.min(T, H - T + channelBottomY)
  const wallBackY = concealed ? channelBottomY : rearFloorY
  const floorVertices = [
    basinLeftX, rearFloorY, floorBackZ, basinRightX, rearFloorY, floorBackZ, basinRightX, frontFloorY, basinFrontZ, basinLeftX, frontFloorY, basinFrontZ,
    basinLeftX, rearFloorY - T, floorBackZ, basinRightX, rearFloorY - T, floorBackZ, basinRightX, frontFloorY - T, basinFrontZ, basinLeftX, frontFloorY - T, basinFrontZ,
  ]
  // Inner walls sit under the deck; where a rim is only the porcelain thickness the outer panel is the basin wall.
  const hasInner = (rim: number) => rim > T + .0005
  const sideWall = (left: number, right: number, rearZ: number, frontZ: number, rearY: number, frontY: number) => [
    left, -T, rearZ, right, -T, rearZ, right, -T, frontZ, left, -T, frontZ,
    left, rearY, rearZ, right, rearY, rearZ, right, frontY, frontZ, left, frontY, frontZ,
  ]
  const eachBasinW = g.basins[0].width
  // The concealed-drain lid always runs the full internal width of each basin.
  const coverWidth3d = eachBasinW * SCALE
  const deckHoles = g.basins.map((basin) => ({ x0: (basin.x - d.overallWidth / 2) * SCALE, x1: (basin.x + basin.width - d.overallWidth / 2) * SCALE, z0: basinBackZ, z1: basinFrontZ }))
  const drainXs = g.drains.map((drain) => (drain.x - d.overallWidth / 2) * SCALE)
  const drainZ = d.drainPosition === 'Rear' ? basinBackZ + d.drainOffsetBack * SCALE : (basinBackZ + basinFrontZ) / 2
  const drainFloorY = -g.bowlDepthDrain * SCALE
  const funnel = g.fallToDrain
  const deepest = Math.max(-rearFloorY, -frontFloorY, g.bowlDepthDrain * SCALE, concealed ? -channelBottomY : 0)
  const slot = (lid?.gap ?? 0) * SCALE
  const coverDepth3d = (lid?.depth ?? 0) * SCALE
  const coverFrontZ = basinBackZ + coverDepth3d
  const upstandH = d.upstandEnabled ? d.backUpstandHeight * SCALE : 0
  const holesPerBasin = Math.max(1, Math.round(d.tapHoleCount))
  const spoutIndex = Math.floor((holesPerBasin - 1) / 2)
  const e = technical

  return <group>
    <DeckSlab width={W} depth={D} thickness={T} holes={deckHoles} material={porcelain} edges={e} />

    <Box size={[W, H - T, T]} position={[0, -T - (H - T) / 2, frontZ - T / 2]} material={side} edges={e} />
    <Box size={[T, H - T, D - T * 2]} position={[-W / 2 + T / 2, -T - (H - T) / 2, 0]} material={side} edges={e} />
    <Box size={[T, H - T, D - T * 2]} position={[W / 2 - T / 2, -T - (H - T) / 2, 0]} material={side} edges={e} />
    <Box size={[W, H - T, T]} position={[0, -T - (H - T) / 2, backZ + T / 2]} material={side} edges={e} />
    {W > 2 * T && D > 2 * T && <Box size={[W - 2 * T, T, D - 2 * T]} position={[0, -H + T / 2, 0]} material={porcelain} edges={e} />}

    {funnel
      ? g.basins.map((basin, index) => <FunnelFloor key={`floor-${index}`} x0={(basin.x - d.overallWidth / 2) * SCALE} x1={(basin.x + basin.width - d.overallWidth / 2) * SCALE} z0={basinBackZ} z1={basinFrontZ}
        wallY={rearFloorY} drain={[drainXs[index], drainFloorY, drainZ]} thickness={T} material={porcelain} edges={e} />)
      : <SolidMesh vertices={floorVertices} material={porcelain} edges={e} />}
    {[[basinLeftX - T, basinLeftX, leftRim], [basinRightX, basinRightX + T, rightRim]].map(([left, right, rim]) =>
      hasInner(rim) && <group key={left}>
        <SolidMesh vertices={sideWall(left, right, floorBackZ, basinFrontZ, rearFloorY, frontFloorY)} material={porcelain} edges={e} />
        {concealed && floorBackZ > basinBackZ && <SolidMesh vertices={sideWall(left, right, basinBackZ, floorBackZ, channelBottomY, channelBottomY)} material={porcelain} edges={e} />}
      </group>)}
    {hasInner(rearRim) && <Box size={[basinW, Math.max(.001, -wallBackY - T), T]} position={[(leftRim - rightRim) / 2, (wallBackY - T) / 2, basinBackZ - T / 2]} material={porcelain} edges={e} />}
    {concealed && <>
      <Box size={[basinW, Math.max(.001, rearFloorY - T - channelBottomY), T]} position={[(leftRim - rightRim) / 2, (rearFloorY - T + channelBottomY) / 2, floorBackZ - T / 2]} material={porcelain} edges={e} />
      {channelFloorThickness > .00001 && <Box size={[basinW, channelFloorThickness, Math.max(.001, floorBackZ - basinBackZ)]} position={[(leftRim - rightRim) / 2, channelBottomY - channelFloorThickness / 2, (basinBackZ + floorBackZ) / 2]} material={porcelain} edges={e} />}
    </>}
    {hasInner(frontRim) && <Box size={[basinW, Math.max(.001, -frontFloorY - T), T]} position={[(leftRim - rightRim) / 2, (frontFloorY - T) / 2, basinFrontZ + T / 2]} material={porcelain} edges={e} />}

    {upstandH > 0 && <Box size={[W, upstandH, T]} position={[0, upstandH / 2, backZ + T / 2]} material={porcelain} edges={e} />}
    {upstandH > 0 && d.sideUpstandsEnabled && [-1, 1].map(sign => <Box key={`side-upstand-${sign}`} size={[T, upstandH, D - T]} position={[sign * (W / 2 - T / 2), upstandH / 2, T / 2]} material={porcelain} edges={e} />)}

    {g.basins.slice(1).map((basin, index) => <Box key={`divider-${index}`} size={[g.dividerWidth * SCALE, Math.max(.001, deepest - T), basinD]} position={[(basin.x - g.dividerWidth / 2 - d.overallWidth / 2) * SCALE, -T - (deepest - T) / 2, (basinBackZ + basinFrontZ) / 2]} material={porcelain} edges={e} />)}

    {lid && coverDepth3d > 0 && drainXs.map((x, index) => <group key={`cover-${index}`}>
      <Box size={[coverWidth3d, T, coverDepth3d]} position={[x, rearFloorY - T / 2, basinBackZ + coverDepth3d / 2]} material={porcelain} edges={e} />
      <PushValve x={x} y={rearFloorY} z={backZ + g.drains[index].y * SCALE} diameter={lid.valveDiameter} materials={materials} />
      {e
        ? <Line points={[[x - coverWidth3d / 2, rearFloorY + .004, coverFrontZ], [x + coverWidth3d / 2, rearFloorY + .004, coverFrontZ]]} color="#62635e" lineWidth={1} />
        : slot > 0 && <Box size={[coverWidth3d, .006, slot]} position={[x, channelBottomY + .004, coverFrontZ + slot / 2]} material={shadowGap} />}
    </group>)}
    {e && d.baseType === 'Sloped Front to Back' && !funnel && <Line points={[[0, frontFloorY + .028, basinFrontZ - .08], [0, rearFloorY + .028, (concealed ? floorBackZ : basinBackZ) + .08]]} color="#73746e" lineWidth={1.4} />}
    {d.drainType === 'Linear' && drainXs.map((x, index) => <Box key={`linear-${index}`} size={[Math.min(d.drainLength, eachBasinW) * SCALE, .01, d.drainWidth * SCALE]} position={[x, drainFloorY + .004, drainZ + d.drainWidth * SCALE / 2]} material={e ? shadowGap : metal} />)}
    {d.drainType === 'Circular' && drainXs.map((x, index) => <group key={`round-${index}`} position={[x, drainFloorY + (funnel ? .012 : .006), drainZ]}>
      <mesh material={e ? shadowGap : metal} receiveShadow><cylinderGeometry args={[d.drainDiameter * SCALE / 2, d.drainDiameter * SCALE / 2, .008, 40]} /></mesh>
      {!e && <mesh position={[0, .0045, 0]} material={shadowGap}><cylinderGeometry args={[d.drainDiameter * SCALE * .32, d.drainDiameter * SCALE * .32, .002, 32]} /></mesh>}
    </group>)}

    {d.tapType === 'Deck Mounted' && g.tapHoles.map((hole, index) => {
      const x = (hole.x - d.overallWidth / 2) * SCALE
      const z = backZ + hole.y * SCALE
      if (e) return <mesh key={index} position={[x, .006, z]} material={shadowGap}><cylinderGeometry args={[d.tapHoleDiameter * SCALE / 2, d.tapHoleDiameter * SCALE / 2, .018, 28]} /></mesh>
      return index % holesPerBasin === spoutIndex
        ? <Tap key={index} x={x} z={z} wall={false} spoutReach={0} metal={metal} />
        : <TapHandle key={index} x={x} z={z} metal={metal} />
    })}
    {d.tapType === 'Wall Mounted' && !e && g.tapHoles.map((hole, index) => <Tap key={index} x={(hole.x - d.overallWidth / 2) * SCALE} z={backZ} wall spoutReach={rearRim + 90 * SCALE} metal={metal} />)}

    {d.drawersEnabled && <Vanity g={g} materials={materials} technical={e} />}
  </group>
}

/** Push-to-open, soft-close drawer: eases open or closed when clicked. */
function Drawer({ index, y, height, innerWidth, frontWidth, bottomOverlay, drawerDepth, frontZ, T, open, onToggle, materials, trayMaterials, technical }: {
  index: number; y: number; height: number; innerWidth: number; drawerDepth: number; frontZ: number; T: number; open: boolean
  frontWidth: number; bottomOverlay: number
  onToggle: (index: number) => void; materials: Materials; trayMaterials: { bottom: Material; sides: Material }; technical: boolean
}) {
  const group = useRef<Group>(null)
  const { invalidate, gl } = useThree()
  const travel = Math.max(0, drawerDepth - T) * .72
  /** Horizontal reveal between the handle-less fronts. */
  const gap = 3 * SCALE
  useFrame((_, delta) => {
    const g = group.current
    if (!g) return
    const target = open ? travel : 0
    const diff = target - g.position.z
    if (Math.abs(diff) < .0005) { g.position.z = target; return }
    // Soft-close style ease: fast start, gentle stop.
    g.position.z += diff * Math.min(1, delta * 7)
    invalidate()
  })
  useEffect(() => { invalidate() }, [open, invalidate])
  const click = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (event.delta > 4) return // ignore orbit drags
    onToggle(index)
  }
  const trayDepth = Math.max(.05, drawerDepth - T - .06)
  const trayH = Math.max(.04, height * .62)
  const trayW = innerWidth - .05
  const trayBottomY = y - height / 2 + .03
  const trayZ = frontZ - T - trayDepth / 2 - .005
  const wall = .012
  return <group ref={group} onClick={click}
    onPointerOver={(event) => { event.stopPropagation(); gl.domElement.style.cursor = 'pointer' }}
    onPointerOut={() => { gl.domElement.style.cursor = '' }}>
    <Box size={[frontWidth, height - gap + bottomOverlay, T]} position={[0, y - bottomOverlay / 2, frontZ - T / 2]} material={materials.porcelain} edges={technical} />
    <Box size={[trayW, wall, trayDepth]} position={[0, trayBottomY, trayZ]} material={trayMaterials.bottom} />
    <Box size={[wall, trayH, trayDepth]} position={[-trayW / 2 + wall / 2, trayBottomY + trayH / 2, trayZ]} material={trayMaterials.sides} />
    <Box size={[wall, trayH, trayDepth]} position={[trayW / 2 - wall / 2, trayBottomY + trayH / 2, trayZ]} material={trayMaterials.sides} />
    <Box size={[trayW, trayH, wall]} position={[0, trayBottomY + trayH / 2, trayZ - trayDepth / 2 + wall / 2]} material={trayMaterials.sides} />
  </group>
}

/**
 * Wall-hung vanity: porcelain-clad sides and underside, handle-less
 * push-to-open drawers that open on click to show the drawer box.
 */
function Vanity({ g, materials, technical }: { g: SinkGeometry; materials: Materials; technical: boolean }) {
  const d = g.design
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const trayMaterials = useMemo(() => ({
    bottom: new MeshStandardMaterial({ color: '#d8d2c8', roughness: .7 }),
    sides: new MeshStandardMaterial({ color: '#8e8c88', roughness: .38, metalness: .7 }),
  }), [])
  useEffect(() => () => { trayMaterials.bottom.dispose(); trayMaterials.sides.dispose() }, [trayMaterials])
  const T = Math.max(.035, d.porcelainThickness * SCALE)
  const H = d.overallHeight * SCALE
  const D = d.overallDepth * SCALE
  const backZ = -D / 2
  const width = g.drawerWidth * SCALE
  // Full-overlay fronts hide the sides and bottom when the drawers are closed.
  const carcassDepth = D - T
  const carcassCentreZ = backZ + carcassDepth / 2
  const drawerDepth = Math.min(d.drawerDepth, d.overallDepth) * SCALE
  const frontZ = D / 2
  const heights = d.drawerHeights.slice(0, d.drawerCount).map((h) => h * SCALE)
  const topGap = d.drawerTopGap * SCALE
  const between = d.drawerGap * SCALE
  const bodyH = heights.reduce((sum, h) => sum + h, 0) + between * Math.max(0, heights.length - 1)
  const top = -H - topGap
  const centreY = top - bodyH / 2
  const innerWidth = width - T * 2
  let cursor = top
  const rows = heights.map((h) => { const y = cursor - h / 2; cursor -= h + between; return { y, h } })
  const clad = technical ? materials.carcass : materials.porcelain
  return <group>
    {/* Porcelain-clad sides run the full depth; the underside is clad as the unit is wall-hung. */}
    <Box size={[T, bodyH, carcassDepth]} position={[-width / 2 + T / 2, centreY, carcassCentreZ]} material={clad} edges={technical} />
    <Box size={[T, bodyH, carcassDepth]} position={[width / 2 - T / 2, centreY, carcassCentreZ]} material={clad} edges={technical} />
    <Box size={[width, T, carcassDepth]} position={[0, top - bodyH - T / 2, carcassCentreZ]} material={clad} edges={technical} />
    <Box size={[innerWidth, bodyH, T / 2]} position={[0, centreY, backZ + T / 4]} material={materials.carcass} />
    {topGap > 0 && <Box size={[width, topGap, D]} position={[0, top + topGap / 2, 0]} material={materials.shadowGap} />}
    {rows.map((row, index) => <Drawer key={index} index={index} y={row.y} height={row.h} innerWidth={innerWidth}
      frontWidth={width} bottomOverlay={index === rows.length - 1 ? T : 0} drawerDepth={drawerDepth} frontZ={frontZ} T={T}
      open={openIndex === index} onToggle={(i) => setOpenIndex((current) => current === i ? null : i)} materials={materials} trayMaterials={trayMaterials} technical={technical} />)}
  </group>
}

// Cut four tiles from the local slab photograph at physical scale. The grout stays 2 mm wide.
function makeRoomTiles(image: HTMLImageElement, tileWidth: number, tileHeight: number, grout: string, tint: string) {
  const tilePixels = 512
  const coursePixels = Math.round(tilePixels * tileHeight / tileWidth)
  const canvas = document.createElement('canvas')
  canvas.width = 2 * tilePixels
  canvas.height = 2 * coursePixels
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = grout
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const joint = 2 * tilePixels / tileWidth
  const sw = image.width * tileWidth / SLAB_MM.width
  const sh = image.height * tileHeight / SLAB_MM.height
  const cuts = [[.1, 0], [.98, .83], [.57, .34], [.02, .97]]
  cuts.forEach(([u, v], i) => {
    ctx.drawImage(image, (image.width - sw) * u, (image.height - sh) * v, sw, sh,
      (i % 2) * tilePixels + joint / 2, Math.floor(i / 2) * coursePixels + joint / 2,
      tilePixels - joint, coursePixels - joint)
    ctx.fillStyle = tint
    ctx.fillRect((i % 2) * tilePixels + joint / 2, Math.floor(i / 2) * coursePixels + joint / 2, tilePixels - joint, coursePixels - joint)
  })
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  return texture
}

function Room({ backZ, floorY, sinkWidth, wallToWall }: { backZ: number; floorY: number; sinkWidth: number; wallToWall: boolean }) {
  const wallW = wallToWall ? sinkWidth : 40, wallH = 16, floorD = 20
  const [limestone, concrete] = useLoader(TextureLoader, [SLAB_SURFACES['Ivory Limestone'].url, SLAB_SURFACES['Warm Concrete'].url])
  const wall = useMemo(() => {
    const t = makeRoomTiles(limestone.image, 1200, 600, '#a8a398', 'rgba(207,205,197,.56)')
    t.repeat.set(wallW / (2400 * SCALE), wallH / (1200 * SCALE))
    t.offset.set(.25 - (t.repeat.x / 2) % .5, 0)
    return t
  }, [limestone, wallW])
  const sideWall = useMemo(() => {
    const t = makeRoomTiles(limestone.image, 1200, 600, '#a8a398', 'rgba(207,205,197,.56)')
    t.repeat.set(floorD / (2400 * SCALE), wallH / (1200 * SCALE))
    return t
  }, [limestone])
  const floor = useMemo(() => {
    const t = makeRoomTiles(concrete.image, 1000, 1000, '#827b72', 'rgba(134,131,125,.3)')
    t.repeat.set(wallW / (2000 * SCALE), floorD / (2000 * SCALE))
    return t
  }, [concrete, wallW])
  useEffect(() => () => wall.dispose(), [wall])
  useEffect(() => () => floor.dispose(), [floor])
  useEffect(() => () => sideWall.dispose(), [sideWall])
  return <group>
    <mesh position={[0, floorY + wallH / 2, backZ]} receiveShadow>
      <planeGeometry args={[wallW, wallH]} />
      <meshPhysicalMaterial map={wall} color="#c6c1b7" roughness={.86} />
    </mesh>
    {wallToWall && [-1, 1].map(sign => <mesh key={sign} position={[sign * wallW / 2, floorY + wallH / 2, backZ + floorD / 2]} rotation={[0, -sign * Math.PI / 2, 0]} receiveShadow>
      <planeGeometry args={[floorD, wallH]} />
      <meshPhysicalMaterial map={sideWall} color="#c6c1b7" roughness={.86} />
    </mesh>)}
    <mesh position={[0, floorY, backZ + floorD / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[wallW, floorD]} />
      <meshPhysicalMaterial map={floor} color="#a6a198" roughness={.67} />
    </mesh>
  </group>
}

export function ThreeDPreview({ g, onCanvas }: { g: SinkGeometry; onCanvas?: (canvas: HTMLCanvasElement) => void }) {
  const [view, setView] = useState<{ preset: ViewPreset }>({ preset: 'perspective' })
  const [dimensions, setDimensions] = useState(() => {
    try { return localStorage.getItem('artiling-3d-dimensions') !== 'off' } catch { return true }
  })
  const toggleDimensions = () => {
    const next = !dimensions
    setDimensions(next)
    try { localStorage.setItem('artiling-3d-dimensions', next ? 'on' : 'off') } catch { /* storage unavailable */ }
  }
  const dimensionLayer = useRef<SVGGElement>(null)
  const [mode, setModeState] = useState<RenderMode>(() => {
    try { const saved = localStorage.getItem(MODE_KEY) as RenderMode | null; return saved && RENDER_MODES.includes(saved) ? saved : 'realistic' } catch { return 'realistic' }
  })
  const setMode = (next: RenderMode) => { setModeState(next); try { localStorage.setItem(MODE_KEY, next) } catch { /* storage unavailable */ } }
  const composer = useRef<EffectComposerImpl>(null)
  const photoStatus = useRef<HTMLDivElement>(null)
  const [surface, setSurfaceState] = useState<SurfaceName>(() => {
    try { const saved = localStorage.getItem(SURFACE_KEY) as SurfaceName | null; return saved && SURFACE_NAMES.includes(saved) ? saved : 'Statuario' } catch { return 'Statuario' }
  })
  const setSurface = (next: SurfaceName) => { setSurfaceState(next); try { localStorage.setItem(SURFACE_KEY, next) } catch { /* storage unavailable */ } }
  const d = g.design
  const linesOnly = mode === 'drawing'
  const realistic = mode === 'realistic' || mode === 'photo'
  const photo = mode === 'photo'
  const materials = useMaterials(!realistic, photo, surface, d.finish)
  const totalDrawerHeight = d.drawersEnabled ? d.drawerTopGap + d.drawerHeights.slice(0, d.drawerCount).reduce((sum, height) => sum + height, 0) + Math.max(0, d.drawerCount - 1) * d.drawerGap : 0
  const totalHeight = (d.overallHeight + totalDrawerHeight) * SCALE
  const upstandHeight = d.upstandEnabled ? d.backUpstandHeight * SCALE : 0
  const extent = useMemo(() => Math.max(d.overallWidth * SCALE, d.overallDepth * SCALE, totalHeight + upstandHeight, 2.5), [d.overallDepth, d.overallWidth, totalHeight, upstandHeight])
  const targetY = -totalHeight * .42
  const backZ = -d.overallDepth * SCALE / 2
  // Freestanding units stand on the floor (overall height is floor to rim); others hang at a typical rim height.
  const floorY = d.mountingType === 'Freestanding' ? -totalHeight - .0005 : -Math.max(RIM_HEIGHT_MM * SCALE, totalHeight + .02)
  const { fall: calculatedFall, to: fallDirection } = describeFall(g)

  return <div className="preview-3d">
    <div className="view-3d-toolbar">
      <div className="view-3d-controls" role="group" aria-label="3D camera views">
        {(['perspective', 'front', 'top', 'side'] as ViewPreset[]).map((preset) => <button key={preset} className={view.preset === preset ? 'active' : ''} aria-pressed={view.preset === preset} onClick={() => setView({ preset })}>{preset}</button>)}
      </div>
      <div className="view-3d-options">
      <div className="view-3d-controls" role="group" aria-label="Render style">
        {RENDER_MODES.map((m) => <button key={m} className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}
          title={m === 'photo' ? 'Path-traced photo render: refines while the camera is still' : undefined}>{m === 'drawing' ? 'Drawing lines' : m}</button>)}
      </div>
      <div className="view-3d-controls"><button className={dimensions ? 'active' : ''} aria-pressed={dimensions} onClick={toggleDimensions}>Dimensions</button></div>
      {realistic && <label className="surface-select"><span>Surface</span>
        <select value={surface} onChange={(event) => setSurface(event.target.value as SurfaceName)}>{SURFACE_GROUPS.map((group) => <optgroup key={group} label={group}>
          {(Object.keys(SLAB_SURFACES) as (keyof typeof SLAB_SURFACES)[]).filter((name) => SLAB_SURFACES[name].group === group).map((name) => <option key={name}>{name}</option>)}
        </optgroup>)}
        <option>Plain white</option></select>
      </label>}
      </div>
    </div>
    <div ref={photoStatus} className="photo-3d-status" hidden />
    <div className="view-3d-help">{realistic ? `${d.finish.toLowerCase()} finish · ` : ''}{photo ? 'Hold still to refine · ' : ''}{!linesOnly && g.concealedLid ? 'Click valve to open or close · ' : ''}{!linesOnly && d.drawersEnabled ? 'Click a drawer to open · ' : ''}Drag to rotate · Wheel to zoom</div>
    {d.baseType === 'Sloped Front to Back' && <div className="fall-3d-indicator"><span>Base fall</span><strong>{calculatedFall} mm {fallDirection === 'level' ? 'level' : `to ${fallDirection}`}</strong></div>}
    <Canvas shadows={{ type: realistic ? VSMShadowMap : PCFShadowMap }} dpr={[1, 2]} frameloop="demand" gl={{ antialias: true, preserveDrawingBuffer: true }} camera={{ fov: 32, near: .01, far: 120 }} onCreated={({ gl }) => onCanvas?.(gl.domElement)} fallback={<div className="webgl-fallback">3D preview is unavailable in this browser.</div>}>
      <color attach="background" args={[realistic ? '#cfc8bd' : '#f3f3ef']} />
      {realistic ? <>
        <Environment files="/lighting/studio-small-09.hdr" environmentIntensity={.85} environmentRotation={[0, 1.15, 0]} />
        <hemisphereLight args={['#f5f7ff', '#b6a48c', .24]} />
        {/* radius is read only by the path tracer: a softbox-sized source for soft, physically correct shadows. */}
        <spotLight ref={(light: SpotLight | null) => { if (light) Object.assign(light, { radius: extent * .32 }) }}
          position={[-extent * .92, extent * .95, extent * .85]} intensity={extent * extent * 6.4}
          angle={.99} penumbra={.96} color="#fff6e8" castShadow
          shadow-mapSize={[1024, 1024]} shadow-bias={-.00012} shadow-normalBias={.003} shadow-radius={9} shadow-blurSamples={12}
          shadow-camera-near={extent * .45} shadow-camera-far={extent * 4} />
        <Room backZ={backZ} floorY={floorY} sinkWidth={d.overallWidth * SCALE} wallToWall={d.wallToWall} />
        {/* In photo mode the path tracer drives this composer itself as its moving-camera fallback. */}
        <EffectComposer ref={composer} enabled={!photo} multisampling={0} enableNormalPass={false}>
          <N8AO aoRadius={.36} distanceFalloff={.75} intensity={1.45} quality="medium" halfRes />
          <SMAA />
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
        </EffectComposer>
        {photo && <PathTracer composer={composer} status={photoStatus} />}
      </> : !linesOnly && <>
        <ambientLight intensity={1.5} />
        <directionalLight position={[6, 9, 7]} intensity={2.4} castShadow shadow-mapSize={[1024, 1024]} />
        <directionalLight position={[-5, 3, -4]} intensity={.7} />
        <Grid position={[0, -totalHeight - .06, 0]} args={[extent * 2.6, extent * 2.6]} cellSize={.25} cellThickness={.35} cellColor="#b8b9b3" sectionSize={1} sectionThickness={.65} sectionColor="#8e8f89" fadeDistance={extent * 2.2} fadeStrength={1.4} infiniteGrid />
      </>}
      {!linesOnly && <SinkModel g={g} materials={materials} technical={!realistic} />}
      {(linesOnly || dimensions) && <DrawingOverlay3D g={g} scale={SCALE} linesOnly={linesOnly} labels={dimensions ? dimensionLayer : undefined} />}
      <CameraControls view={view} extent={extent} targetY={targetY} wallToWall={d.wallToWall} />
    </Canvas>
    {dimensions && <svg className="view-3d-dimensions" aria-label="3D dimensions"><g ref={dimensionLayer} /></svg>}
  </div>
}
