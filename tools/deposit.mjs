// Direct deposit (P3, ruled Alpha 17 Dec 2026): turns a kit file into the
// SQL that Claude Chat runs with its Supabase tool, so a kit lands in the
// app without Import. It uses the app's own kit reader and version merge,
// so a deposited kit is exactly what Import would have stored.
//
// Never built into the app. Run from the repo root:
//   npx esbuild tools/deposit.mjs --bundle --platform=node --format=esm --outfile=/tmp/deposit.mjs
//   node /tmp/deposit.mjs KIT_FILE [TWIN_FILE]
//
// KIT_FILE: the .kit.json to deposit.
// TWIN_FILE: only when the owner already has a kit with the same kit code:
//   a JSON file holding that row as {"id","kit_version","source","content"},
//   read first with
//   select id, kit_version, source, content from workbook_kits
//   where owner_id = '<owner>' and lower(content->>'id') = '<kit code>' and content->>'format' is distinct from 'tally-roadmap';
//
// Prints one SQL statement. It only ever adds a kit or moves an existing kit
// to a newer version. It never deletes, and never touches ticks or notes.
import { readFileSync } from 'node:fs'
import { readKit, rowFromKit } from '../src/lib/kitFormat.js'
import { compareVersions, updateKit as mergeVersion } from '../src/lib/kitUpdate.js'

export const OWNER = 'dccbffe3-139d-44e4-a87d-5ac545c44e5f'
export const SOURCE = 'Claude Chat'

function lit(value) {
  // A dollar-quoted literal whose tag cannot occur in the text.
  const s = String(value)
  let tag = 'k'
  while (s.includes('$' + tag + '$')) tag += 'k'
  return '$' + tag + '$' + s + '$' + tag + '$'
}
const opt = (v) => (v == null ? 'null' : lit(v))

export function depositSql(raw, twin = null) {
  const r = readKit(raw)
  if (!r.ok) return { ok: false, why: r.error + ' ' + JSON.stringify(r.vars || {}) }
  const kit = r.kit
  if (!kit.source) kit.source = SOURCE
  const row = rowFromKit(kit)

  if (twin) {
    const order = compareVersions(kit.version, twin.kit_version)
    if (order <= 0) return { ok: false, why: `the app already has version ${twin.kit_version}; this file is ${kit.version}` }
    row.content = mergeVersion(twin.content, kit).content
    if (!row.source && twin.source) row.source = twin.source
    // Same guard as the app: only if the kit still holds the version read.
    const sql = `update workbook_kits set title = ${lit(row.title)}, kit_version = ${lit(row.kit_version)}, source = ${opt(row.source)}, language = ${lit(row.language)}, content = ${lit(JSON.stringify(row.content))}::jsonb, updated_at = now()
where id = ${lit(twin.id)}::uuid and owner_id = ${lit(OWNER)}::uuid and kit_version = ${lit(twin.kit_version)}
returning id, title, kit_version;`
    return { ok: true, kind: 'update', facts: r.facts, sql }
  }

  // A group the owner already has, in any capitals, is joined as written there.
  const group = row.group_name
    ? `coalesce((select group_name from workbook_kits where owner_id = ${lit(OWNER)}::uuid and lower(group_name) = lower(${lit(row.group_name)}) limit 1), ${lit(row.group_name)})`
    : 'null'
  const sql = `insert into workbook_kits (owner_id, title, kit_version, source, language, group_name, content)
select ${lit(OWNER)}::uuid, ${lit(row.title)}, ${lit(row.kit_version)}, ${opt(row.source)}, ${lit(row.language)}, ${group}, ${lit(JSON.stringify(row.content))}::jsonb
where not exists (select 1 from workbook_kits where owner_id = ${lit(OWNER)}::uuid and lower(content->>'id') = ${lit(kit.id)} and content->>'format' is distinct from 'tally-roadmap')
returning id, title, kit_version;`
  return { ok: true, kind: 'insert', facts: r.facts, sql }
}

if (process.argv[2]) {
  const raw = readFileSync(process.argv[2], 'utf8')
  const twin = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null
  const out = depositSql(raw, twin)
  if (!out.ok) { console.error('NOT DEPOSITED: ' + out.why); process.exit(1) }
  console.error(`${out.kind}: ${out.facts.phases} big steps, ${out.facts.checks} checks`)
  console.log(out.sql)
}
