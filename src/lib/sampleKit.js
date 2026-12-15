// The one built-in kit, so the app can be tried before Import exists.
// Build-phase data: safe to delete at any time.
// The shape of `content` is provisional until the kit format is ruled:
//   phases[]  the big steps, each with
//     key, title, tool          tool = where the big step happens
//     steps[] { key, text, cmd? }   cmd = { label, text }, the dark box
//     checkpoint? { key, text }     the green band, tickable
//     watch?  text                  the amber band
//     stop?   text                  the red band

export const SAMPLE_SOURCE = 'sample'

export const SAMPLE_KIT = {
  title: 'Sample kit: Boil eggs',
  kit_version: '1.0',
  source: SAMPLE_SOURCE,
  language: 'en',
  content: {
    phases: [
      {
        key: '1',
        title: 'Get ready',
        tool: 'Kitchen',
        steps: [
          { key: '1a', text: 'Take the eggs out of the fridge.' },
          { key: '1b', text: 'Fill a pot with enough water to cover the eggs.' },
        ],
        checkpoint: { key: 'cp1', text: 'Eggs and pot are ready.' },
      },
      {
        key: '2',
        title: 'Boil',
        tool: 'Stove',
        steps: [
          { key: '2a', text: 'Bring the water to a rolling boil.' },
          { key: '2b', text: 'Lower the eggs in with a spoon.' },
          { key: '2c', text: 'Start a timer.', cmd: { label: 'Timer', text: 'Soft 7:00 · Hard 10:00' } },
        ],
        checkpoint: { key: 'cp2', text: 'The timer has run out.' },
        watch: 'Boiling water. Lower the eggs slowly so nothing splashes.',
      },
      {
        key: '3',
        title: 'Cool and peel',
        tool: 'Sink',
        steps: [
          { key: '3a', text: 'Move the eggs into cold water for 2 minutes.' },
          { key: '3b', text: 'Crack the shell all round and peel.' },
        ],
        checkpoint: { key: 'cp3', text: 'The eggs are peeled.' },
        stop: 'Turn the stove off before you carry on.',
      },
    ],
  },
}
