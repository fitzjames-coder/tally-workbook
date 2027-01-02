# TALLY kit format

Format `tally-kit`, version 1. Approved 16 Dec 2026 (build brief, L26).

A kit is one text file. Its name ends in `.kit.json`. The same file is what
you paste or choose in **Import**, what another AI is asked to write, and
what **Share** will make. The reader is `src/lib/kitFormat.js`. A full real
kit is in `docs/examples/test-corner-fusion-xtool-m2.kit.json`.

The file is JSON. Text before or after the kit, and a code fence around it,
are ignored on import.

The prompt that asks another AI for a kit (New kit, "From another AI", Step 6b)
is `src/lib/aiPrompt.js`. It describes this format in plain words, at one of
three detail levels, and ends with "MY QUESTION:" for you to type under.
When this format changes, change that prompt with it.

## The kit

| Field | Needed | What it is |
| --- | --- | --- |
| `format` | yes | Always `"tally-kit"`. |
| `format_version` | yes | `1`. Read as 1 when it is missing or not a number. A higher number is turned down. |
| `id` | yes | The kit's own name for itself, for example `"test-corner-fusion-xtool-m2"`. It stays the same in every later version of the kit, so a newer file can replace the kit and keep its ticks and notes. Capital letters make no difference. |
| `title` | yes | Shown on the card and at the top of the kit. |
| `version` | yes | The kit's version, for example `"1.0"`, without a leading "v". It goes up when the instructions change. |
| `language` | yes | Two letters, normally `"en"` or `"de"`. A kit is never translated on its own. |
| `source` | no | Who wrote it, for example `"Claude Chat"` or `"ChatGPT"`. Shown as "from …". The word `"sample"` belongs to the built-in sample and is dropped. |
| `group` | no | The group the kit files itself into, up to 60 characters. If you already have a group of that name, whatever its capitals, the kit joins it. |
| `cover` | no | The name of one of the kit's own `pictures`, shown small on the kit's card, like a logo. A name the kit doesn't hold is left out. |
| `keep` | no | `true` for a permanent kit run again and again: it can't be deleted by accident, Start over clears its ticks for each run, and a newer version stays kept. |
| `origin` | no | Where the kit was written, for example `"Claude Chat · project Cyberdeck build · TALLY Workbook build · 16 Dec 2026"`. Shown in the Ask Claude block, so a conversation can tell whether the kit came from it and point to the right one. |
| `level` | no | `"simple"`, `"concise"` or `"detailed"`. |
| `summary` | no | What the kit is for, one or two sentences. |
| `needs` | no | List of things to have ready. Shown as "You need". |
| `notes` | no | List of remarks and assumptions for the whole kit. |
| `watch` | no | A watch-out that holds for the whole kit (amber band). |
| `stop` | no | A stop rule that holds for the whole kit (red band). |
| `phases` | yes | The big steps, in order. At least one. |
| `pictures` | no | Pictures by name, see below. |
| `files` | no | Files to download, see below. |
| `links` | no | Sources: a list of `{ "label", "url" }`. Web addresses only. |

## A big step (`phases[]`)

| Field | Needed | What it is |
| --- | --- | --- |
| `key` | yes | Short and unique among the big steps: `"1"`, `"2"`, `"F"`. The notes box is stored under it. Same rule as line keys below. |
| `title` | yes | The big step's name. |
| `tool` | no | Where it happens: an app, a machine, the bench. |
| `input` | no | What goes in. |
| `output` | no | What comes out, with exact file names. |
| `only_if` | no | Makes the whole big step conditional, for example `"Step 3 fails"`. It can be ticked but does not count toward progress. |
| `intro` | no | One opening paragraph. |
| `picture` | no | The name of one picture from `pictures`. |
| `file` | no | The key of one of the kit's `files`, or a list of keys. Shown as buttons. |
| `steps` | yes* | The lettered lines, see below. |
| `table` | no | One small table: `{ "head": [..], "rows": [[..], ..] }`. Every row is as wide as the head. On a phone each row is shown as a block: the first cell is its title, the other cells follow with their headings. |
| `checkpoint` | no | `{ "key", "text", "items" }`. One tick. `items` is an optional list of conditions that must all hold. |
| `watch` | no | Amber band. |
| `stop` | no | Red band. |
| `note` | no | Cream band for a plain remark. |

\* A big step needs at least one step or a checkpoint.

## A line (`steps[]`)

| Field | Needed | What it is |
| --- | --- | --- |
| `key` | yes | The chip shown next to the line: `"2c"`. Up to 12 characters: letters, digits, dot, dash or underscore, starting with a letter or digit, and not a word that already means something to the app's language, such as `constructor` or `toString`. Unique in the whole kit, checkpoints included, because ticks are stored by it. Keep a line's key the same from one version to the next. |
| `text` | yes | The instruction. |
| `only_if` | no | Makes the line conditional, for example `"Box Joint is not listed"`. Not counted toward progress. |
| `boxes` | no | Dark boxes under the line: a list of `{ "label", "text" }`. For menu paths, commands and exact values to type or save as. |
| `picture` | no | The name of one picture from `pictures`. |

## Marks inside text

Text is plain. Three marks are understood, and nothing else:

- `` `exact name` `` for file names, parameter names and anything typed as written
- `**strong**`
- `[label](https://address)` for a link

Kit text is never treated as HTML.

## Pictures

`pictures` maps a name to `{ "alt", "svg" }` for a drawn diagram,
`{ "alt", "data" }` for an embedded picture (`data:image/...`), or
`{ "alt", "url", "page" }` for a real photo from the web (ruled 17 Dec,
Alpha): `url` is the https address of the image itself, `page` the https
page it is on. A web photo shows inside the step like any picture, with
"Photo: site" under it linking to its page. It loads only with a
connection, can vanish if the site removes it, and is fetched without
telling the site which page asked (no referrer). It runs no code. Picture names
follow the same rule as keys. A step or a big step shows a picture by naming
it in `picture`. A big step's picture shows under its opening line, a
step's picture under its text and boxes. Tap a picture to see it full size.
The `alt` text is shown under the picture as its caption.

A drawing is SVG text that starts with `<svg` (an XML line, a DOCTYPE without
an inner part, and comments may come first). Give the root tag a `viewBox`
so the app can keep the drawing's room before it has loaded. A picture is a `data:image/png`, `jpeg`, `gif`, `webp` or
`svg+xml` address in base64. Both are only ever shown as an image, so a
drawing can't run code or load anything from the web; scripts and links
inside it do nothing. Pictures are kept inside the kit's own row in the
database, with no picture store (P5, ruled 16 Dec). Photos should be shrunk
before they go into a kit file, because the whole file is at most 1 MB.
A picture name the kit doesn't hold shows nothing. When the kits together
are too large for the phone's own storage, the copy kept for use without a
connection leaves the pictures out; they show again once online.

## 3D models

`models` maps a name (same rule as keys) to a model; a big step, a line or
a roadmap feature shows one by naming it in `model` (Step 15, 26 Dec).
It shows as a tile, "Tap to open in 3D". Opening it loads the 3D view
(three.js 0.188.0), full screen, one at a time; closing frees it. The view
works without a connection once the app has been opened online.

A model is `{ "title", "up", "views", "parts", "tags", "guides", "actions",
"still", "glass_label" }`, in millimetres:

- `views.close` (required) and `views.whole` (optional, a button named by
  its `label`): `target`, `dist`, `front`, optional `back` (Other side) and
  `follow` (a part id the target moves with).
- `parts` (at most 64): `id`, `label`, `color` and optional `edge`
  (`#rrggbb`), `view` (`close`, `whole` or `both`), `dir` and `dist` (where
  it goes when pulled apart), optional `glass` 0–1 (See inside), and the
  packed shape: `box` `[minx,miny,minz,maxx,maxy,maxz]`, `v` (each point as
  three 0–65535 numbers inside the box, two bytes each, little-endian,
  base64) and `f` (triangles as two-byte point numbers, base64). At most
  65535 points a part, 200000 triangles a model. `tools/pack-model.mjs`
  packs plain numbers or STL files.
- `tags` (labels, shown above 45 percent): `text`, `part`, `at`, optional
  `whole`. `guides` (dashed lines, shown above 30 percent): `from`, `part`.
- `actions` (buttons, at most 12): `label` and `moves`, each `slide`
  (millimetres), `tilt` (degrees about `pivot`) or `squeeze` (0–0.95 toward
  `pivot`) along `axis`. A press plays for 0.9 s, in and back out; with
  reduced motion it jumps.
- `still`: one of the kit's pictures to show on the tile.

Names never cover the model (Step 15a): they sit in the empty space around it
with a line to their part. When they don't all fit, the parts get numbered
dots and the names go in a list next to the view. Short names fit best. The
Labels button switches them off.

A model is data only, checked when the file is read: it never runs code,
loads anything from the web or becomes HTML. A model name the kit doesn't
hold shows nothing. Models travel with Share, Import, newer versions and
direct deposit; a newer version without `models` keeps the old ones. When
kits are too large for the phone's own storage, the offline copy leaves
models out with the pictures and says so. The 3D Model Request card on New
kit asks a chat that runs code to make one from STL, 3MF, STEP or OBJ files.
`docs/examples/loose-buttons-3d.kit.json` is the sample.

## Files to download

Step 17 (sketch approved 2 Jan 2027). A kit or a roadmap never holds a print or
laser file itself. `files` is a list of rows that open the page each file is
on, usually a private files page on claude.ai with a Save button per file:

```json
{"key":"lid","title":"Case lid","file":"case-lid.3mf","size":"294 KB","url":"https://claude.ai/artifact/...#lid","image":"data:image/jpeg;base64,...","note":"Print it face down"}
```

- `title` (or `file`) and an https `url` are required; a row without them turns
  the kit down and says which one. `key` is made from its place when missing:
  up to 40 characters, unique among the files. At most 40 files.
- `image` is a small picture of the part, at most 80,000 characters; a kit may
  name one of its `pictures` in `picture` instead.
- The badge is the file name's ending: amber for 3MF, STL, STEP, OBJ and GCODE,
  deep blue for SVG, DXF and XCS, navy for the rest.
- A big step, a line, a roadmap feature or a build shows a file as a button by
  naming its key (or its exact file name) in `file`. A key the kit doesn't hold shows nothing.
- A newer version that leaves `image` out keeps the picture if it is the same file (same name, or same title and key). The
  text a roadmap sends to a conversation leaves the pictures out.
- The page needs a connection, and its own sign-in. Share sends the rows, not
  the files.

## Limits and rules

- One kit file is at most 1 MB, pictures and 3D models included.
- Progress counts every line and checkpoint except "only if" lines and "only if" big steps. A kit needs at least one line that counts.
- Ticks and notes are not part of a kit file. They leave the app through Export, and one big step at a time through Ask Claude.
- A work sheet's verification list is not copied into a kit. The checkpoints and Export do that job.
- Unknown fields are dropped on import. One old name is still read: `cmd` on a line, a single dark box, from before the format was approved.

## Shared kits

Share (Step 6) makes a kit file from a kit you have: everything the kit
carries, its pictures included, plus your ticks and notes in one optional
part (P9, ruled Bravo):

```json
"progress": { "ticks": ["1a", "C1"], "notes": { "2": "Used the orbital sander" } }
```

`ticks` lists line keys, `notes` maps big-step keys to text. On import, only
keys the kit has are kept, and a note is at most 20,000 characters. A new kit
brings them in; a newer version of a kit you already have leaves them out
and keeps yours. Notes not yet saved are taken as typed. Ticks on
crossed-out lines stay with you, and the crossed-out lines themselves are
not in the file.

## Newer versions

A kit file whose `id` matches a kit you already have, with a higher
`version`, replaces that kit's instructions. Versions are compared number
by number, so `1.10` is newer than `1.9`. The same version again, or an
older one, is turned down. The kit keeps its list, its group, your ticks and
your notes, because ticks are stored by line key and notes by big-step key.

So a line keeps its key from one version to the next when it means the same
thing. Write the version in quotes ("1.10"); a bare number is read as it is
written. 1.0, 1.0.0 and 1.00 count as the same version, and 1.0-beta is
older than 1.0. A version is at most 20 characters. A line or big step whose key is gone is shown crossed out in its old
place, tagged with the version that took it out. A key that is new is tagged
new, and a line whose text, command boxes, "only if" or checkpoint items
changed is tagged changed. A key that an earlier version took out and this
one brings back is tagged back, and keeps the tick it had. Crossed-out lines count
nothing.

The app stores what it needs for this beside the kit's own fields: `update`,
`removed` and `removed_phases`. They are not part of a kit file, and a kit file
that carries them has them dropped on import. Share, when it comes, must
leave them out. The server takes an update only if it still holds the
version the phone saw, so an older file can never overwrite a kit updated
on another phone. Notes on a big step that was taken out still go out with
Export.
