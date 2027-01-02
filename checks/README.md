# Checks

Claude's own test walks for TALLY Workbook. They are not part of the app and
are never built or deployed. Each one drives the app at phone width in
Chrome (Playwright) against a stand-in database held inside the script, so
no real data is read or written.

Run them against a local build:

```
cp .env.example .env.production.local   # then put any stand-in URL in it, e.g. https://abcdefghijklmnopqrst.supabase.co
npx vite build && npx vite preview --port 4173 --strictPort
node checks/check_app6.js http://localhost:4173 /tmp/out abcdefghijklmnopqrst docs/examples/test-corner-fusion-xtool-m2.kit.json
```

The last argument but one is the 20-letter project ref of the stand-in URL.
Every walk ends with a line `PROBLEMS: []` when nothing went wrong.

| Script | What it walks |
| --- | --- |
| check_app.js | Sign-in screen, language switch, About, lock (Step 2b) |
| check_app2.js | No connection and an expired login (Step 2b) |
| check_app3.js | Kit list: lists, pin, archive, delete, sample (Step 2c) |
| check_app4.js | Open kit: ticks, notes, lost answers, offline (Step 3) |
| check_app5.js | Sign-in on a line that loses answers (Step 3, G15) |
| check_app6.js | New kit and Import by paste and file (Step 4b) |
| check_app7.js | Status colours and sort on the list (Step 4f) |
| check_app8.js | Export and Ask Claude (Step 4c) |
| check_app9.js | Groups: move in, between and out, import into a group (Step 4d) |
| check_app10.js | Kept group names, Rename and Delete for groups (Step 4g) |
| check_app11.js | Kit versions: a newer kit file replaces a kit you have (Step 4e) |
| check_app12.js | Pictures from the kit file, full-size view, a drawing that tries to run code (Step 5) |
| check_app13.js | Share: a kit file with ticks and notes, the download fallback, and importing one (Step 6a) |
| check_app14.js | From another AI: the format prompt with three levels, and a reply pasted back (Step 6b) |
| check_app15.js | Read aloud with the phone's voice, and real photos from the web (Step 6c) |
| check_app16.js | Pause, Resume and Stop on the read-aloud buttons: place kept, screen lock and calls pause, focus after Stop, German labels |
| check_app17.js | The Workbook bot (Step 7): a kit from the bot in the chosen level and language, errors, the format prompt in German, a question inside a kit kept as a note |
| check_app18.js | Ticks and notes without a connection (Step 8a): kept on the phone, survive a reload, sent when back (kit closed too), a lost answer, a kit deleted elsewhere, German |
| check_app19.js | Roadmap tab (Step 9a): four tabs in one row, import, ticks and notes, newer version, archive, delete, German. |
| check_app20.js | Roadmap Update sheet and change band (Step 9b): copy text with ticks and notes, wrong or same version turned down, text and .md file updates, ticks kept, German. |
| check_app21.js | Roadmap prompt card on New roadmap (Step 9c): copies the prompt, English and German, no overflow. |
| check_app22.js | End of build sheet on an open roadmap (Step 10): three modes, copied text carries mode, ticks and notes, German, no overflow. |
| check_app23.js | Roadmap sketches (Step 11): tiles on the roadmap and a feature, full view, locked frame (no parent access, nothing fetched, links inert), sketch rule in Update, change band, limit of 6. |
| check_app24.js | Full sketch view (Step 11a): close bar and Close button stay in view even with a phone-tall frame, jump links scroll inside the sketch, outside links do nothing. |
| check_app25.js | Permanent kits (Step 12): Keep from the kit file, lock and cover on the card, no Delete while kept, Start over clears ticks and keeps notes, a newer version stays kept, copy on dark boxes, German. |
| check_app26.js | Working Conventions (Step 13): upload two files, Replace one file (the other stays), two-tap Remove, Add a file, copy with the skip note, download each file, replace with a newer file, refuse a non-text file, another device replaced them meanwhile, never in the Kits or Roadmap lists, offline copy, German. |
| check_app27.js | Available Tools (Step 14): card last on New kit, add three tools, refuse a duplicate name, edit one in place, untick one and copy only the ticked, ticks kept after reload, Select all, two-tap Remove, changed on another device meanwhile, never in the lists, offline copy, German. |
| check_app28.js | 3D models (Step 15): needs `/tmp/seed28.json` (seeded from `docs/examples/loose-buttons-3d.kit.json`). Tiles in the kit, three.js not loaded before opening, labels inside the screen without overlap, six buttons at 46 px, turn and zoom, pull apart hides labels at 40%, a press, See inside, Whole case tags, Other side, close frees the view and returns focus, Escape, keys, six in a row when wide, dark, German, offline. |
| check_app29.js | Names in the 3D view (Step 15a): needs `/tmp/seed29.json` (seeded from `checks/data/labels.kit.json`, boxes the size of three real models). Five screen shapes and a notched phone sideways; counts model pixels under every name while turning, zoomed in and out, pulled apart, Other side; dots and list when names do not fit; Labels off; turning the phone. |
| check_app30.js | The idea bank (Step 16): Idea Request copy, paste and file, wrong text, a taken id, list order and count, the drawer, states, chew text, newer version, promote, delete for good, a refused save, a lost answer, offline, New kit pointing to Ideas, German, contrast and fit at 390 and 320 px. |
| check_app31.js | Files in kits and roadmaps (Step 17), from `checks/data/files.kit.json`: rows that can't work are named, the box, badges, pictures, links and buttons, a tap ticks nothing, Ask and Share, newer versions keep the right pictures, offline, a roadmap and its update text, the prompts, German, 320/390/820 px. |
| check_reader.mjs | The kit reader on good and broken kit text (bundle first, see its top lines) |
| shot.js | Screenshots of a local HTML page at phone width |
| make_icons.py | The placeholder home-screen icons |

Needs Playwright and a Chrome; the scripts were written in Claude's own
workspace, where Chrome sits at /usr/bin/google-chrome.

## Direct deposit (P3, ruled Alpha 17 Dec 2026)

`tools/deposit.mjs` turns a kit file into one SQL statement that Claude Chat runs with its Supabase tool on the shared database. It uses the app's own kit reader and version merge, so the stored kit is what Import would store. It only adds a new kit, or moves a kit with the same kit code to a newer version (pass the current row as the second file). It never deletes and never touches ticks or notes. Usage is at the top of the file. Never built into the app.
