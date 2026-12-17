// The format prompt for another AI, such as ChatGPT (brief L8, L9, Step 6b).
// You copy it, paste it into that AI's conversation, and type your question
// under it. The AI answers with a kit file or with kit text, and you import
// either. The prompt is in English, the language these AIs follow best; it
// asks for the kit in the language of your question.

export const LEVELS = ['simple', 'concise', 'detailed']

const LEVEL_RULES = {
  simple: 'SIMPLE: the shortest kit that still gets the job done. Few big steps, one short line per action, a dark box only where something must be typed or clicked exactly. No table, no drawings, no "only if" lines unless the task really branches. A checkpoint only on the big steps where a mistake would be costly.',
  concise: 'CONCISE: the middle level. Every action as its own line, exact values, menu paths and file names in dark boxes, one checkpoint per big step. A watch-out band where people commonly go wrong. A drawing only when a shape or layout is hard to put in words.',
  detailed: 'DETAILED: the fullest kit. Everything in Concise, plus: what you need before you start, notes on assumptions, the tool, input and output of each big step, short reasons where a step looks odd, checkpoints with their conditions as items, watch-out and stop bands, a small table where values are compared, drawings where they help, "only if" lines or big steps for the usual problems, and sources as links.',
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

export function formatPrompt(level) {
  const lv = LEVELS.includes(level) ? level : 'concise'
  return [
    'TALLY WORKBOOK KIT REQUEST',
    '',
    'I use a phone app called TALLY Workbook. It holds step-by-step instructions as "kits": big steps, lettered lines I tick off, dark boxes for exact values, coloured bands for checkpoints and warnings, and pictures. Answer the question at the end of this message with ONE kit in the exact format below, so I can import it.',
    '',
    'DETAIL LEVEL',
    LEVEL_RULES[lv],
    '',
    'HOW TO DELIVER IT',
    '- If the kit has pictures, give it as a downloadable file named <id>.kit.json (use your file or code tool if you have one).',
    '- Otherwise, or if you can\'t make files, put the whole kit in ONE code block. Nothing else inside the block.',
    '- Plain JSON only: double quotes, no comments, no trailing commas. Write the version in quotes, for example "1.0".',
    '- Outside the file or block, at most one short sentence. Don\'t repeat the steps in your answer.',
    '',
    'THE KIT (one JSON object)',
    '- "format": "tally-kit" and "format_version": 1. Always.',
    '- "id": a short lower-case name made of words and dashes, for example "boil-eggs". If you send a newer version of the same kit later, keep the same id.',
    '- "title": shown on the card. "version": "1.0" for a new kit. "language": two letters for the language of my question, for example "en" or "de"; write all the kit text in that language.',
    `- "source": "ChatGPT" (or your own name). "level": "${lv}".`,
    '- Optional: "summary" (one or two sentences), "needs" (list of things to have ready), "notes" (list of assumptions), "watch" and "stop" (one warning each for the whole kit), "group" (a short name to file the kit under), "links" (list of {"label", "url"}, web addresses only).',
    '- "phases": the big steps, in order, at least one.',
    '',
    'A BIG STEP',
    '- "key": short and unique among big steps: "1", "2", "3"; a fallback big step can be "F".',
    '- "title". Optional: "tool" (the app, machine or place), "input", "output" (with exact file names), "intro" (one paragraph), "picture" (a picture name), "note" (a plain remark), "watch" (amber warning), "stop" (red stop rule), "only_if" (makes the whole big step conditional, for example "Step 3 fails").',
    '- "steps": the lettered lines. Optional "checkpoint": {"key", "text", "items"}: one tick that confirms the big step worked; "items" is an optional list of conditions that must all hold.',
    '- Optional "table": {"head": [..], "rows": [[..], ..]}, every row as wide as the head. At most one per big step.',
    '',
    'A LINE',
    '- "key": the chip shown next to it, for example "2c": the big step\'s key plus a letter. A checkpoint\'s key is "C" plus the big step\'s key, for example "C2". Every key in the kit must be unique. At most 12 characters: letters, digits, dot, dash or underscore.',
    '- "text": the instruction, one action per line.',
    '- Optional "boxes": list of {"label", "text"} dark boxes under the line, for menu paths (MENU ▸ Item), commands, exact values and names to type or save as.',
    '- Optional "only_if": makes the line conditional, for example "The button is greyed out". Optional "picture": a picture name.',
    '',
    'TEXT MARKS',
    'Plain text only, never HTML. Three marks work: `exact name` for anything typed as written, **strong**, and [label](https://address) for a link.',
    '',
    'PICTURES',
    '- "pictures" maps a name (same rule as keys) to {"alt", "svg"} for a drawing or {"alt", "data"} for an image.',
    '- A drawing is SVG text starting with <svg, with xmlns="http://www.w3.org/2000/svg" and a viewBox. Simple shapes and labels only: no scripts, no links, no external images or fonts. "alt" is the caption shown under it.',
    '- An image is a "data:image/png;base64,..." or jpeg address, shrunk first. The whole kit must stay under 1 MB.',
    '- A big step or a line shows a picture by naming it in "picture".',
    '',
    'RULES',
    '- Put a checkpoint wherever I could get it wrong without noticing, and say in it what I should see.',
    '- Never invent menu names, values or file names. If you are not sure, say so in the line or in "notes".',
    '- If I ask for changes later, send the whole kit again with the same id, a higher version (1.1, 1.2, ...), and the same keys for lines that mean the same thing, so my ticks stay.',
    '',
    'A SHORT EXAMPLE (concise, no pictures)',
    JSON.stringify(EXAMPLE),
    '',
    'MY QUESTION:',
    '',
  ].join('\n')
}
