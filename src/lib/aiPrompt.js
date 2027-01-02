// The format prompt for another AI, such as ChatGPT (brief L8, L9, Step 6b).
// You copy it, paste it into that AI's conversation, and type your question
// under it. The AI answers with a kit file or with kit text, and you import
// either. The prompt is in English, the language these AIs follow best; it
// asks for the kit in the language of your question.

export const LEVELS = ['simple', 'concise', 'detailed']
// The languages a kit can be asked for (Step 7, ruling Alpha: a kit is
// written in the language you pick, so it never needs translating).
export const LANGS = ['en', 'de']
const LANG_NAME = { en: 'English', de: 'German (as written in Germany)' }
// The name the built-in bot signs its kits with.
export const BOT_SOURCE = 'Workbook bot'
// The first line of the prompt. A paste that holds it is the prompt itself,
// not the AI's answer (its example would otherwise import as a kit).
export const PROMPT_MARK = 'TALLY WORKBOOK KIT REQUEST'
// Claude Direct Deposit (P3, ruled Alpha 17 Dec 2026): the same kit rules,
// handed to a Claude conversation that writes the kit straight into the app.
// It holds PROMPT_MARK, so pasting it into Import is still turned down.
export const DEPOSIT_MARK = PROMPT_MARK + ' · CLAUDE DIRECT DEPOSIT'
export const DEPOSIT_SOURCE = 'Claude Chat'
// Everything a Claude conversation needs to put a kit into the app itself.
// Fitz gave the standing approval this states (P3 Alpha); it covers adding
// kits and newer versions only.
const DEPOSIT_STEPS = [
  '- Do not hand me a file to import. Put the kit into my app yourself, with your code workspace and your Supabase tool. I have given standing approval for exactly this: add a new kit, or a newer version of a kit with the same id. Never delete anything, never write the tables workbook_ticks or workbook_notes, never touch any other table, kit or database.',
  '- 1. Save the kit as <id>.kit.json in your workspace. Plain JSON only: double quotes, no comments, no trailing commas.',
  '- 2. Clone https://github.com/fitzjames-coder/tally-workbook (main branch). The repo is private. If the clone works, you already have access: skip the rest of this sentence. Only if it fails with not found or access denied, attach the repository fitzjames-coder/tally-workbook with your GitHub tool (for example add_repo), then clone again. In it run: npm ci, then: npx esbuild tools/deposit.mjs --bundle --platform=node --format=esm --outfile=/tmp/deposit.mjs, then: node /tmp/deposit.mjs <id>.kit.json. It checks the kit with the app\'s own reader and prints ONE SQL statement. If it says NOT DEPOSITED, fix the kit and run it again.',
  '- 3. If I may already have this kit (same id), first run, with the Supabase tool on project laarwveygjhgdtetputb: select id, kit_version, source, content from workbook_kits where owner_id = \'dccbffe3-139d-44e4-a87d-5ac545c44e5f\' and lower(content->>\'id\') = \'<id>\' and coalesce(content->>\'format\', \'tally-kit\') = \'tally-kit\'; save the row as JSON and pass it as a second file: node /tmp/deposit.mjs <id>.kit.json row.json. The version must be higher than mine.',
  '- 4. Run the printed SQL with the Supabase tool on project laarwveygjhgdtetputb, and only that project. Never the Logbook project bxvterjezmupvgwkpnwc.',
  '- 5. It returns the kit\'s id, title and version. No row back means I already have a kit with that id and nothing was written: say so.',
  '- 6. Reply in one line: the kit\'s title and that it is in Workbook. Don\'t repeat the steps.',
  '- If you have no Supabase tool or no code workspace, say so in one line and give me the kit as a downloadable file named <id>.kit.json instead, so I can import it.',
]

// Files to download (Step 17): the app only links to them, so each one needs
// a page of its own. The same rule goes into the kit and the roadmap prompt.
const fileRules = (what, canPublish) => [
  `- If I need a file to do this (a 3D print file, a laser file, a PDF or the like), the ${what} can't hold the file itself. It shows a row with a picture of the part that opens the page the file is on. List each one in "files": {"key", "title", "file", "size", "url", "image", "note"}.`,
  '- "key": a short name such as "lid", unique among the files: letters a to z, digits, dot, dash or underscore, no spaces and no umlauts, at most 40 characters. "title": plain words, such as "Case lid". "file": the exact file name with its ending (.3mf, .stl, .svg, .dxf, .pdf). "size": such as "294 KB". "url": the https address that opens the page with that file.',
  '- "image": a small picture of the part as a "data:image/jpeg;base64,..." address, about 200 pixels square and under 15 KB. Leave it out rather than send a picture of something else. "note" (optional): what I should know to find or use the file.',
  ...(canPublish !== false ? ['- If you are Claude and can publish artifacts: put the files on a files page before you write this. That is one artifact for the project, private to me, with the files themselves in it, and for each part its picture, its name and a Save button that uses the downloads capability. If the project already has such a page, add to it. Give each part an id, and use <page address>#<id> as its "url".'] : []),
  ...(canPublish !== true ? ['- If you can\'t publish such a page (ChatGPT, for example): use the address of this chat if you know it, and say in "note" where in the chat the file is. If you have no working address, leave the file out of "files" and tell me so. Never make an address up.'] : ['- Never make an address up. If a file has no page, leave it out of "files" and tell me so.']),
]

// The same, short, for the roadmap text that goes back to a conversation.
export const updateFileRules = (has) => [
  has
    ? 'FILES: keep "files" and every "file" or "files" name as they are unless they changed in this conversation. Their pictures are left out here and stay in my app; send "image" only for a new or changed file.'
    : 'FILES: if this conversation made files I have to download (3D print, laser, PDF), you may add them as "files".',
  'A new file is {"key", "title", "file", "size", "url", "image", "note"}: "url" is the https address of the page it is on (Claude: put it on the project\'s files page first, a private artifact with a Save button per file, and point to the part with #id), "image" a small data:image/jpeg;base64 picture under 15 KB. The feature or build that needs it names its key in "file". Never make an address up.',
]

const LEVEL_RULES = {
  simple: 'SIMPLE: the shortest kit that still gets the job done. Few big steps, one short line per action, a dark box only where something must be typed or clicked exactly. No table, no pictures, no "only if" lines unless the task really branches. A checkpoint only on the big steps where a mistake would be costly.',
  concise: 'CONCISE: the middle level. Every action as its own line, exact values, menu paths and file names in dark boxes, one checkpoint per big step. A watch-out band where people commonly go wrong. A real photo or a drawing only when what something looks like is hard to put in words.',
  detailed: 'DETAILED: the fullest kit. Everything in Concise, plus: what you need before you start, notes on assumptions, the tool, input and output of each big step, short reasons where a step looks odd, checkpoints with their conditions as items, watch-out and stop bands, a small table where values are compared, real photos or drawings where they help, "only if" lines or big steps for the usual problems, and sources as links.',
}

const EXAMPLE = {
  format: 'tally-kit',
  format_version: 1,
  id: 'boil-eggs',
  title: 'Boil eggs',
  version: '1.0',
  language: 'en',
  source: 'ChatGPT',
  level: 'concise',
  summary: 'Soft or hard boiled eggs in one pot.',
  needs: ['Eggs from the fridge', 'A pot with a lid', 'A timer'],
  phases: [
    {
      key: '1',
      title: 'Boil',
      tool: 'Stove',
      steps: [
        { key: '1a', text: 'Put the eggs in the pot and cover them with cold water by about 2 cm.' },
        { key: '1b', text: 'Bring to the boil, then set the timer.', boxes: [{ label: 'Soft', text: '6 min' }, { label: 'Hard', text: '10 min' }] },
      ],
      checkpoint: { key: 'C1', text: 'The timer has gone off.' },
    },
    {
      key: '2',
      title: 'Cool and peel',
      steps: [
        { key: '2a', text: 'Move the eggs to cold water for **2 minutes**.' },
        { key: '2b', text: 'Peel from the round end.', only_if: 'You are eating them now' },
      ],
      watch: 'Hot water: lift the eggs out with a spoon.',
    },
  ],
}

// lang: 'en' or 'de' writes the kit in that language whatever the question
// is in; anything else, the language of the question. forBot: the version
// the built-in bot is given (Step 7): it answers with the JSON alone and
// draws its pictures, because it can't look at the web.
export function formatPrompt(level, lang = null, forBot = false, forDeposit = false) {
  const lv = LEVELS.includes(level) ? level : 'concise'
  const ln = LANGS.includes(lang) ? lang : null
  const language = ln
    ? `"language": "${ln}". Write all the kit text in ${LANG_NAME[ln]}, whatever language my question is in.`
    : '"language": two letters for the language of my question, for example "en" or "de"; write all the kit text in that language.'
  const deliver = forDeposit
    ? DEPOSIT_STEPS
    : forBot
    ? ['- Answer with the kit\'s JSON object and nothing else: no code block, no words before or after it.', '- Plain JSON only: double quotes, no comments, no trailing commas.']
    : [
        '- If the kit has drawings or embedded images, give it as a downloadable file named <id>.kit.json (use your file or code tool if you have one).',
        '- Otherwise, or if you can\'t make files, put the whole kit in ONE code block. Nothing else inside the block.',
        '- Plain JSON only: double quotes, no comments, no trailing commas.',
        '- Outside the file or block, at most one short sentence. Don\'t repeat the steps in your answer.',
      ]
  const pictures = forBot
    ? [
        '- "pictures" maps a short name, such as "p1", "p2" (at most 12 characters, same rule as keys), to {"alt", "svg"}: a drawing. "alt" is the caption shown under it. You can\'t look at the web, so never give a photo address.',
        '- A drawing is SVG text starting with <svg, with a viewBox, written on ONE line, with single quotes inside it so the JSON stays valid. Simple shapes and labels only: no scripts, no links, no external images or fonts. Keep each drawing small.',
      ]
    : [
        '- "pictures" maps a short name, such as "p1", "p2" (at most 12 characters, same rule as keys), to {"alt", "svg"} for a drawing, {"alt", "url", "page"} for a real photo from the web, or {"alt", "data"} for an embedded image. "alt" is the caption shown under it.',
        '- A real photo is often better than a drawing: for a product, a part, a tool or what something should look like. "url" is the https address of the image file itself, "page" the https address of the web page it is on. Use only photos you actually found on that page; never make an address up. If you can\'t browse the web, use a drawing instead.',
        '- A drawing is SVG text starting with <svg, with a viewBox, written on ONE line, with single quotes inside it so the JSON stays valid. Simple shapes and labels only: no scripts, no links, no external images or fonts.',
        '- An image is a "data:image/png;base64,..." or jpeg address, shrunk first. The whole kit must stay under 1 MB.',
      ]
  return [
    forDeposit ? DEPOSIT_MARK : PROMPT_MARK,
    '',
    forDeposit
      ? 'I use a phone app called TALLY Workbook. It holds step-by-step instructions as "kits": big steps, lettered lines I tick off, dark boxes for exact values, coloured bands for checkpoints and warnings, and pictures. Answer the question at the end of this message with ONE kit in the exact format below, then put it straight into my app as described under HOW TO DELIVER IT.'
      : 'I use a phone app called TALLY Workbook. It holds step-by-step instructions as "kits": big steps, lettered lines I tick off, dark boxes for exact values, coloured bands for checkpoints and warnings, and pictures. Answer the question at the end of this message with ONE kit in the exact format below, so I can import it.',
    '',
    'DETAIL LEVEL',
    LEVEL_RULES[lv],
    '',
    'HOW TO DELIVER IT',
    ...deliver,
    '',
    'THE KIT (one JSON object)',
    '- "format": "tally-kit" and "format_version": 1. Always.',
    '- "id": a short lower-case name made of words and dashes, for example "boil-eggs". If you send a newer version of the same kit later, keep the same id.',
    '- "title": shown on the card. "version": "1.0" for a new kit. ' + language,
    forDeposit ? `- "source": "${DEPOSIT_SOURCE}". "level": "${lv}". Also "origin": this conversation's project, name and today's date, for example "Cyberdeck build · Laser test corner · 17 Dec 2026".`
      : forBot ? `- "source": "${BOT_SOURCE}". "level": "${lv}".` : `- "source": "ChatGPT" (or your own name). "level": "${lv}".`,
    '- Optional: "summary" (one or two sentences), "needs" (list of things to have ready), "notes" (list of assumptions), "watch" and "stop" (one warning each for the whole kit), "group" (a short name to file the kit under), "links" (list of {"label", "url"}, web addresses only), "cover" (the name of one of the kit\'s own pictures, shown small on the kit\'s card, like a logo), "keep": true (only for a kit I will run again and again, such as a start-up checklist).',
    '- "phases": the big steps, in order, at least one.',
    '- Every field is one text unless it says list. "needs", "notes", "links", "steps", "boxes" and "items" are lists.',
    '',
    'A BIG STEP',
    '- "key": short and unique among big steps: "1", "2", "3"; a fallback big step can be "F".',
    '- "title". Optional: "tool" (the app, machine or place), "input", "output" (with exact file names), "intro" (one paragraph), "picture" (a picture name), "note" (a plain remark), "watch" (amber warning), "stop" (red stop rule), "only_if" (makes the whole big step conditional, for example "Step 3 fails").',
    '- "steps": the lettered lines. Optional "checkpoint": {"key", "text", "items"}: one tick that confirms the big step worked, saying what I should see; "items" is an optional list of conditions that must all hold. At most one checkpoint per big step.',
    '- Optional "table": {"head": [..], "rows": [[..], ..]}. Every heading has text, there is at least one row, and every row is as wide as the head. At most one per big step.',
    '',
    'A LINE',
    '- "key": the chip shown next to it, for example "2c": the big step\'s key plus a letter. A checkpoint\'s key is "C" plus the big step\'s key, for example "C2". Every key in the kit must be unique. At most 12 characters: letters, digits, dot, dash or underscore.',
    '- "text": the instruction, one action per line.',
    '- Optional "boxes": list of {"label", "text"} dark boxes under the line, for menu paths (MENU ▸ Item), commands, exact values and names to type or save as. Each box is always {"label", "text"}, never a bare text.',
    '- Optional "only_if": makes the line conditional, for example "The button is greyed out". Optional "picture": a picture name.',
    '',
    'TEXT MARKS',
    'Plain text only, never HTML. Three marks work: `exact name` for anything typed as written, **strong**, and [label](https://address) for a link.',
    '',
    'PICTURES',
    ...pictures,
    '',
    ...(forBot ? [] : ['FILES I HAVE TO DOWNLOAD', ...fileRules('kit', forDeposit ? true : undefined), '- A line or a big step that needs the file names its key in "file": "lid", or a list of keys. It then shows as a button right there.', '']),
    'RULES',
    '- How many checkpoints, warnings and pictures to use follows the detail level above.',
    '- Never invent menu names, values or file names. If you are not sure, say so in the line or in "notes".',
    '- If I ask for changes later, send the whole kit again with the same id, a higher version (1.1, 1.2, ...), and the same keys for lines that mean the same thing, so my ticks stay.',
    '- If my question below is missing, reply only: Ready.',
    '',
    'A SHORT EXAMPLE (no pictures)',
    JSON.stringify({ ...EXAMPLE, level: lv, ...(ln ? { language: ln } : {}), ...(forBot ? { source: BOT_SOURCE } : {}), ...(forDeposit ? { source: DEPOSIT_SOURCE } : {}) }),
    '',
    'MY QUESTION:',
    '',
  ].join('\n')
}

// TALLY Workbook Heads Up (17 Dec 2026): a short note for any AI, Claude or
// ChatGPT, dropped into a new or ongoing conversation. It asks for nothing
// now; it says a Workbook prompt may come later, asks the AI to check before
// long instructions, and to name longer sets of steps lightly.
export const HEADS_UP_MARK = 'TALLY WORKBOOK HEADS UP'
export const HEADS_UP = [
  HEADS_UP_MARK,
  '',
  'No action needed right now. Please read this and reply in one short line that you understand it.',
  '',
  'I use a phone app called TALLY Workbook that holds step-by-step instructions as checklists, called kits. Later in this conversation I may ask you to turn a set of instructions into a Workbook kit. If I do, I will paste a separate prompt that tells you the exact format and how to hand it over. Until then, just carry on with me as normal.',
  '',
  'From now on, two small things:',
  '1. Before you give me a long or intricate set of instructions (many steps, sub-steps or exact values), ask me first whether I want it here in the chat, or whether I would rather give you my Workbook prompt first.',
  '2. When you give me a longer set of steps, give it a short name, for example "Set 1: Mount the antenna", so I can point to it later. Keep it light: no special format.',
  '',
].join('\n')

// Convention Drift (17 Dec 2026): a short reminder for any conversation that
// has drifted from Fitz's working conventions, above all the card style.
export const DRIFT = [
  'CONVENTION DRIFT: You are drifting. Go back to my Working Conventions Brief and Annex A now, above all the card style.',
  'Anything I must do, test or choose comes as the same card as earlier in this chat: steps with a "What you see" line, Pass when / Fail if / By design bands, tap buttons. Decisions as cards too. Briefings short, result first.',
  'Reply in one line, then resend your last reply in the right format if it drifted.',
].join('\n')

// The roadmap prompt (Step 9c): for any AI. Talk the project through first;
// only on "make the roadmap" does it write the roadmap file.
export const ROADMAP_MARK = 'TALLY WORKBOOK ROADMAP PROMPT'
export function roadmapPrompt(lang) {
  const code = lang === 'de' ? 'de' : 'en'
  const language = code === 'de' ? 'German (Deutsch), language "de"' : 'English, language "en"'
  return [
    ROADMAP_MARK,
    '',
    'I keep build roadmaps in my TALLY Workbook app. A roadmap lists a project\'s big features in the order they get built, and each feature\'s small builds. I tick them off by hand.',
    '',
    'HOW WE WORK',
    '1. First talk the project through with me: ask what it is, what I already have, and what matters most. One question at a time, short.',
    '2. Write nothing in the format below until I say "make the roadmap" (or the same in my language).',
    `3. Then reply with the roadmap as plain JSON text in one code block, or as a downloadable file named <id>.roadmap.json. Write all the roadmap text (title, goal, every why and every title) in ${language}.`,
    '',
    'THE FORMAT',
    `{"format":"tally-roadmap","format_version":1,"id":"short-id","title":"Project name","version":"1.0","language":"${code}","source":"<your name, for example ChatGPT or Claude>","goal":"One line: what the finished project does","features":[{"key":"1","title":"Feature title","why":"One line: why it comes at this point","builds":[{"key":"1a","title":"Small build"},{"key":"1b","title":"Small build","only_if":"wanted"}]}]}`,
    '',
    'RULES',
    '- id: lower case letters, digits and dashes, up to 80 characters. It never changes.',
    '- version: "1.0" for a new roadmap.',
    '- features: in build order. Every feature has a title and its builds; "why" is optional.',
    '- key: up to 11 letters, digits, dots or dashes, unique in the whole roadmap. Features 1, 2, 3; their builds 1a, 1b, 2a. No key may be "f" followed by a feature\'s key (no "f1" when feature "1" exists).',
    `- language: two lower-case letters, "${code}". Never "de-DE" or "en-US".`,
    '- Titles: short, plain words, at most 200 characters.',
    '- "only_if": "wanted" marks a feature or build that is optional.',
    '- sketches (optional): the layout sketches we drew in this conversation, so they stay with the roadmap. "sketches" on the roadmap for the whole layout, "sketches" on a feature for that feature: [{"title":"Home screen","html":"<!DOCTYPE html>..."}]. Each html is a complete page on its own: inline CSS with fixed colours, any images as data: addresses, nothing loaded from the web. At most 6 per place, the whole file under 1 MB.',
    ...fileRules('roadmap').map((x, i) => (i === 0 ? x.replace('- If I need', '- files (optional): if I need') : x)),
    '- A feature or a build that needs the file names its key in "file": "lid", or a list of keys.',
    '- No other fields, no comments in the JSON.',
    '',
    'UPDATES',
    'Later I may paste a TALLY WORKBOOK ROADMAP UPDATE with my ticks and notes. Then answer "No change", or give the whole updated roadmap the same way: same id, version raised by 0.1, every key I already have kept, new features or builds given new keys, removed ones left out. Then say in one line what changed.',
    '',
    'Reply now in one short line that you understand, then ask your first question.',
    '',
  ].join('\n')
}

// 3D Model Request (Step 15): for a chat that can run code. It turns 3D
// files (STL, 3MF, STEP or OBJ) into a Workbook "models" block, packed the
// way lib/models.js reads it, inside a kit file.
export const MODEL_MARK = 'TALLY WORKBOOK 3D MODEL REQUEST'
export const MODEL_REQUEST = [
  MODEL_MARK,
  '',
  'I use a phone app called TALLY Workbook. A kit (a JSON file of steps) can carry 3D models that the app shows as an exploded view: I turn it, pinch to zoom, pull the parts apart with a slider and press buttons that move parts. Please turn the 3D files I attach (STL, 3MF, STEP or OBJ) into one model in the exact format below. You need a tool that runs code; if you have none, say so in one sentence and stop.',
  '',
  'HOW TO DELIVER IT',
  '- If I attach a kit file (.kit.json), put the model under its "models" and name it in the "model" of the big step or line it belongs to; raise the kit\'s "version" (1.0 becomes 1.1). Otherwise make a small new kit with one big step that shows the model.',
  '- Give the kit as a downloadable file named <id>.kit.json. Plain JSON, no comments. The whole file must stay under 1 MB; simplify shapes until it does.',
  '- Outside the file, at most two short sentences: what you modelled and anything you were unsure of.',
  '',
  'THE MODEL',
  '- "models" maps a short name (at most 12 characters: letters, digits, dot, dash, underscore) to one model. A big step, a line or a roadmap feature shows it with "model": "<name>". At most 8 models in a kit.',
  '- A model is {"title", "up", "views", "parts", "tags", "guides", "actions"}. Numbers are millimetres. "up" is the direction that points up on screen, for example [0,0,1].',
  '- "views": {"close": {...}, "whole": {...}}. "close" is required; "whole" is optional and gets a button named by its "label", for example "Whole case". Each view: "target" [x,y,z] the point looked at, "dist" the camera distance, "front" a direction from the target to the camera, optional "back" for the Other side button, optional "follow": a part id the target moves with when parts pull apart.',
  '- "parts": at most 64. Each {"id", "label", "color" "#rrggbb", "edge" optional "#rrggbb", "view" "close" | "whole" | "both", "dir" [x,y,z] the direction it moves when pulled apart, "dist" how far at 100 percent, "glass" optional 0 to 1 (how see-through it gets with See inside), "box", "v", "f"}. A detailed close-up and a simpler whole view can use different parts.',
  '- Packing the shape: "box" is [minx,miny,minz,maxx,maxy,maxz] of the part\'s corner points. Each corner point becomes three whole numbers round((value - min) / (max - min) * 65535), 0 when max equals min, stored as unsigned 16-bit little-endian, x y z per point, then base64: that is "v". "f" is the triangles: three point numbers each (counting from 0), unsigned 16-bit little-endian, base64. Share corner points between triangles. At most 65535 points per part and 200000 triangles per model.',
  '- "tags": the labels, at most 40. Each {"text", "part", "at" [x,y,z] where it points in the close view, optional "whole" [x,y,z] in the whole view}. "at" is where the part sits before pulling apart; the app moves it with the part. Labels show above 45 percent.',
  '- "guides": dashed lines showing where a part goes, at most 40. Each {"from" [x,y,z], "part"}: the line runs from that point, moved with the part, back to the point. They show above 30 percent.',
  '- "actions": buttons, at most 12, such as "Press plus". Each {"label", "moves": [...]}, at most 8 moves. A move is {"part", "kind", "axis" [x,y,z], "amount", "pivot" [x,y,z]}: "slide" moves by amount millimetres along axis; "tilt" turns by amount degrees about axis through pivot; "squeeze" shrinks along axis by amount (0 to 0.95) toward pivot. A press plays in and back out.',
  '- Optional "still": the name of one of the kit\'s pictures to show on the tile; otherwise the app draws a plain tile.',
  '',
  'RULES',
  '- Use the real shapes from my files; never invent dimensions. Keep the parts in their assembled positions; "dir" and "dist" do the pulling apart.',
  '- A model is data only: no code, no web addresses, no HTML.',
  '- Check your file before you give it: decode every part and confirm each triangle\'s numbers are below its point count.',
  '',
  'MY FILES AND WHAT TO SHOW:',
  '',
].join('\n')

// The idea bank (Step 16). One request for ChatGPT and Claude alike: it turns
// one line into a small idea card. The chew text carries an idea back to a
// chat, which talks it through and answers with the same idea, newer.
export const IDEA_MARK = 'TALLY WORKBOOK IDEA REQUEST'
export const IDEA_CHEW_MARK = 'TALLY WORKBOOK IDEA TO CHEW ON'
const ideaLang = (lang) => (lang === 'de' ? ['de', 'German (Deutsch)'] : ['en', 'English'])
const ideaFormat = (lang, version = '1.0') => [
  'THE IDEA CARD',
  `{"format":"tally-idea","format_version":1,"id":"short-id","title":"Short name","version":"${version}","language":"${ideaLang(lang)[0]}","source":"<your name, for example ChatGPT or Claude>","status":"banked","what":"What it is, in one or two plain sentences","why":"Why it caught my eye, in my words","question":"The one thing to settle next","details":["Anything else worth keeping"]}`,
  '',
  'RULES',
  '- id: lower case letters, digits and dashes, up to 60 characters, made from the title. It never changes.',
  '- title: up to 60 characters. what: required. why: only if I said why; otherwise leave it out. details: optional, short points, at most 20; when there are more, merge them so nothing is lost.',
  '- Only what I said or what we worked out together. Never invent facts, prices or sizes.',
  `- Write the text in ${ideaLang(lang)[1]}. Valid JSON: straight double quotes, no comments, no trailing commas, no other fields.`,
]
const IDEA_HANDOVER = [
  'HOW TO HAND IT OVER',
  '- If you are Claude and have both a code workspace and a Supabase tool, save it into my app yourself. I have given standing approval for exactly this: add a new idea, or a newer version of an idea with the same id. Never delete anything, never touch any other row, table or database.',
  '  1. Save the card as <id>.idea.json. Clone https://github.com/fitzjames-coder/tally-workbook (main branch, private; only if that fails with not found or access denied, attach the repository with your GitHub tool and clone again). In it run: npm ci, then: npx esbuild tools/deposit.mjs --bundle --platform=node --format=esm --outfile=/tmp/deposit.mjs',
  '  2. With the Supabase tool on project laarwveygjhgdtetputb run: select id, kit_version, source, content from workbook_kits where owner_id = \'dccbffe3-139d-44e4-a87d-5ac545c44e5f\' and lower(content->>\'id\') = \'<id>\' and content->>\'format\' = \'tally-idea\'; If a row comes back, save that row as row.json.',
  '  3. Run: node /tmp/deposit.mjs <id>.idea.json (add row.json when there was one). It checks the card and prints ONE SQL statement. Run exactly that on the same project, never on project bxvterjezmupvgwkpnwc. No row back means nothing was saved: say so.',
  '  4. Reply in one line that the idea is in my Workbook.',
  '- Otherwise reply with the card as plain JSON in ONE code block, so I can copy it with one tap, and nothing else but one short line.',
]
export function ideaRequest(lang) {
  return [
    IDEA_MARK,
    '',
    'I keep an idea bank in my TALLY Workbook app. An idea just came to me and I want it written down before I forget it. Turn it into one small idea card.',
    '',
    'HOW WE WORK',
    '- If my idea is at the end of this message, make the card right away. Ask nothing first, however short it is.',
    '- If there is no idea yet, answer "Ready. What is the idea?" and wait.',
    '- Put the open point in "question". If I want to talk more first, I will say so; then make the card when I say "save the idea" (or the same in my language).',
    '- If I ask for a change after you gave me the card, give the whole card again: same id, version raised by 0.1 (1.0, then 1.1). Another idea gets its own id and starts at 1.0.',
    '',
    ...ideaFormat(lang),
    '',
    ...IDEA_HANDOVER,
    '',
    'MY IDEA:',
    '',
  ].join('\n')
}
export function ideaChewText(ideaText, version, lang) {
  const next = String(version).replace(/(\d+)$/, (n) => String(Number(n) + 1))
  return [
    IDEA_CHEW_MARK,
    '',
    'This is an idea from the idea bank in my TALLY Workbook app. I want to chew on it with you.',
    '',
    'HOW WE WORK',
    '- Talk it through with me: what it could be, what speaks against it, what it would take. Be honest when it is weak. One question at a time, short. Start with its "question".',
    '- Write no card until I say "save the idea" (or the same in my language).',
    `- Then give the whole idea card again: the same id, version "${next}", everything still true kept, what we worked out added to "details", and the next open point in "question".`,
    '',
    'THE IDEA',
    ideaText,
    '',
    ...ideaFormat(lang, next),
    '',
    ...IDEA_HANDOVER,
    '',
    'Reply now with your first question.',
    '',
  ].join('\n')
}
// Promote: the roadmap prompt, with the idea as the project to plan.
export function ideaRoadmapPrompt(ideaText, lang) {
  const all = roadmapPrompt(lang).trimEnd().split('\n')
  const last = all.pop()
  return [...all, 'THE PROJECT', 'This started as an idea in my idea bank. Plan from it, and don\'t ask me again what it already says:', ideaText, '', last, ''].join('\n')
}
