// The one built-in kit, so the lists can be tried before Import exists.
// Build-phase data: safe to delete at any time.
// The shape of `content` is provisional until the kit format is ruled.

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
          { key: '2b', text: 'Lower the eggs in with a spoon and start a timer: 7 minutes for soft, 10 for hard.' },
        ],
        checkpoint: { key: 'cp2', text: 'The timer has run out.' },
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
      },
    ],
  },
}
