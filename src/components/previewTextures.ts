import { CanvasTexture, RepeatWrapping } from 'three'

// Periodic, interpolated noise. The surface repeats without a seam when orbiting close up.
function grain(x: number, y: number, cells: number) {
  const u = x * cells, v = y * cells
  const i = Math.floor(u), j = Math.floor(v)
  const fade = (t: number) => t * t * (3 - 2 * t)
  const a = fade(u - i), b = fade(v - j)
  function sample(dx: number, dy: number) {
    let h = Math.imul((i + dx) % cells + 1, 374761393) + Math.imul((j + dy) % cells + 1, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  return (sample(0, 0) * (1 - a) + sample(1, 0) * a) * (1 - b)
    + (sample(0, 1) * (1 - a) + sample(1, 1) * a) * b
}

/** Linear data for glaze roughness and height, independent of the printed stone pattern. */
export function makeGrainTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size
    const signal = grain(u, v, 54) * .55 + grain(u, v, 123) * .3 + grain(u, v, 10) * .15
    const i = (y * size + x) * 4
    pixels.data[i] = Math.round(255 * signal)
    pixels.data[i + 1] = Math.round(255 * (.68 + .32 * signal))
    pixels.data[i + 2] = pixels.data[i]
    pixels.data[i + 3] = 255
  }
  ctx.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 4
  return texture
}
