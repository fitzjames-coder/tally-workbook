// Pictures that ride inside a kit file (Step 5, P5). Shared by the kit
// reader and the screen, so both judge a picture the same way.

const COMMENT = '<!--(?:[^-]|-(?!->))*-->\\s*' // one comment; it can't run past its own -->
// A drawing may open with an XML line, a DOCTYPE without an inner part, and
// comments, before <svg. XML is case-sensitive, so only a lower-case <svg counts.
// Each part can be read only one way, so a long run of comments that
// doesn't end in <svg is turned down at once rather than slowly.
export const SVG_START = new RegExp('^(?:<\\?xml[^>]*>\\s*)?(?:' + COMMENT + ')*(?:<!DOCTYPE svg[^>\\[]*>\\s*(?:' + COMMENT + ')*)?<svg[\\s>]')
// A picture is a plain image type, sent as base64.
export const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i

// The root <svg ...> tag of a drawing: where it starts and ends, or null.
function rootTag(svg) {
  const m = SVG_START.exec(svg)
  if (!m) return null
  const start = m[0].length - 5 // the match ends with "<svg" and one more character
  const end = svg.indexOf('>', start)
  return end === -1 ? null : { start, end }
}

// A drawing shown as an image must name the SVG namespace on its root tag,
// which kit files written by hand often leave out.
export function svgWithNamespace(svg) {
  const root = rootTag(svg)
  if (!root) return null
  const tag = svg.slice(root.start, root.end)
  if (/\sxmlns\s*=/.test(tag)) return svg
  return svg.slice(0, root.start + 4) + ' xmlns="http://www.w3.org/2000/svg"' + svg.slice(root.start + 4)
}

// The shape of a picture (width / height), so its room is kept on the
// screen before it has loaded and the kit doesn't jump. null when unknown.
export function pictureRatio(pic) {
  try {
    if (typeof pic?.svg === 'string') {
      const root = rootTag(pic.svg)
      if (!root) return null
      const tag = pic.svg.slice(root.start, root.end)
      const vb = /\sviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(tag)
      const w = vb ? Number(vb[1]) : Number((/\swidth\s*=\s*["']([\d.]+)/.exec(tag) || [])[1])
      const h = vb ? Number(vb[2]) : Number((/\sheight\s*=\s*["']([\d.]+)/.exec(tag) || [])[1])
      return w > 0 && h > 0 ? w / h : null
    }
    if (typeof pic?.data === 'string') {
      const head = atob(pic.data.slice(pic.data.indexOf(',') + 1, pic.data.indexOf(',') + 1 + 44).replace(/\s+/g, ''))
      const byte = (i) => head.charCodeAt(i)
      if (head.startsWith('\x89PNG')) { // width and height sit in the first chunk
        const w = (byte(16) << 24 | byte(17) << 16 | byte(18) << 8 | byte(19)) >>> 0
        const h = (byte(20) << 24 | byte(21) << 16 | byte(22) << 8 | byte(23)) >>> 0
        return w > 0 && h > 0 ? w / h : null
      }
      if (head.startsWith('GIF')) {
        const w = byte(6) | byte(7) << 8
        const h = byte(8) | byte(9) << 8
        return w > 0 && h > 0 ? w / h : null
      }
    }
  } catch { /* not readable: no room kept */ }
  return null
}

export function pictureSrc(pic) {
  if (!pic || typeof pic !== 'object') return null
  if (typeof pic.svg === 'string' && pic.svg) {
    const svg = svgWithNamespace(pic.svg)
    return svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : null
  }
  if (typeof pic.data === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(pic.data)) return pic.data
  if (isWebPhoto(pic)) return pic.url
  return null
}

// A real photo from the web (ruled 17 Dec, Alpha): only an https address.
export const isWebPhoto = (pic) => typeof pic?.url === 'string' && /^https:\/\//i.test(pic.url) && !pic.svg && !pic.data

// The website a photo comes from, as shown under it: "example.com".
export function siteOf(address) {
  try { return new URL(address).hostname.replace(/^www\./, '') } catch { return '' }
}
