# The idea card

One idea in the idea bank (Step 16, sketch approved 1 Jan 2027). Plain JSON,
pasted or as a file named `<id>.idea.json`. The Idea Request on New idea asks
a chat for it; `src/lib/ideaFormat.js` reads it.

```json
{"format":"tally-idea","format_version":1,"id":"wall-mount","title":"Wall mount for the tablet","version":"1.0","language":"en","source":"ChatGPT","status":"banked","what":"A printed holder by the front door.","why":"I keep looking for the tablet.","question":"Screws or strong tape?","details":["The tablet weighs 350 g"]}
```

- `title` and `what` are required. Without an `id`, it is made from the title;
  without a `version`, it is 1.0.
- `why`, `question`, `details` (the prompts ask for at most 20 short points; the app takes 40), `source` and
  `language` are optional.
- `status`: a chat may say `banked` or `chewing`. `promoted` and `rejected`
  are only ever set by a tap in the app.
- The same `id` with a higher version replaces the idea's text. It comes back
  as Chewing, out of the drawer too; a promoted idea stays promoted. A first
  version (1.0) with a taken `id` but another title is saved as a new idea.
- Text that is too long is turned down with a message, never cut.

An idea is a row in `workbook_kits` with `content.format` = `tally-idea` and
`list` = `archived`; the app never shows it among kits or roadmaps. It has no
ticks or notes. Promote copies the roadmap prompt with the idea in it. Delete
erases the row, and only a rejected idea can be deleted. Claude may save ideas
directly with `tools/deposit.mjs`: new ideas and newer versions only.
