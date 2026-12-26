// Packs plain 3D shapes into a TALLY Workbook model (Step 15).
// Usage: node tools/pack-model.mjs SPEC.json OUT.json
// SPEC is a model in the Workbook's shape, except that each part has
// either "points" and "triangles" (plain numbers) or "stl" (the path of an
// STL file, binary or text) in place of "box", "v" and "f". OUT is the
// model, packed and checked, ready to go under "models" in a kit file.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { packPart, readModels } from '../src/lib/models.js'

function readStl(path) {
  const buf = readFileSync(path)
  const pts = []
  const ascii = buf.slice(0, 5).toString() === 'solid' && buf.toString('latin1').includes('facet')
  if (ascii) {
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g
    let m
    while ((m = re.exec(buf.toString('latin1')))) pts.push(+m[1], +m[2], +m[3])
  } else {
    const n = buf.readUInt32LE(80)
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12
      for (let k = 0; k < 9; k++) pts.push(buf.readFloatLE(o + k * 4))
    }
  }
  // Corner points shared by triangles are stored once.
  const seen = new Map()
  const points = []
  const triangles = []
  for (let i = 0; i < pts.length; i += 3) {
    const key = pts[i].toFixed(4) + ',' + pts[i + 1].toFixed(4) + ',' + pts[i + 2].toFixed(4)
    let at = seen.get(key)
    if (at === undefined) { at = points.length / 3; seen.set(key, at); points.push(pts[i], pts[i + 1], pts[i + 2]) }
    triangles.push(at)
  }
  return { points, triangles }
}

const [specPath, outPath] = process.argv.slice(2)
if (!specPath || !outPath) { console.error('Usage: node tools/pack-model.mjs SPEC.json OUT.json'); process.exit(2) }
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
const base = dirname(resolve(specPath))
spec.parts = spec.parts.map(p => {
  const { points, triangles, stl, ...rest } = p
  const shape = stl ? readStl(resolve(base, stl)) : { points, triangles }
  return { ...rest, ...packPart(shape.points, shape.triangles) }
})
const check = readModels({ model: spec })
if (check.error) { console.error('Not a valid model:', check.error, check.vars); process.exit(1) }
const text = JSON.stringify(spec)
writeFileSync(outPath, text)
console.log(`Packed ${spec.parts.length} parts, ${(text.length / 1024).toFixed(0)} KB`)
