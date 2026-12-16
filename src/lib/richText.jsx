// Kit text may carry three marks and nothing else:
//   `exact name`    shown in a typewriter face
//   **strong**      shown bold
//   [label](https://address)   a link, web addresses only
// Everything is built as text, never as HTML, so kit text cannot bring
// markup or script into the app.
const MARKS = '`([^`]+)`|\\*\\*([^*]+)\\*\\*|\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)'

export default function Rich({ text }) {
  if (typeof text !== 'string' || text === '') return null
  const marks = new RegExp(MARKS, 'g')
  const parts = []
  let last = 0
  let m
  while ((m = marks.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const key = m.index
    if (m[1] !== undefined) parts.push(<code key={key} className="code">{m[1]}</code>)
    else if (m[2] !== undefined) parts.push(<strong key={key}>{m[2]}</strong>)
    else parts.push(<a key={key} href={m[4]} target="_blank" rel="noopener noreferrer">{m[3]}</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}
