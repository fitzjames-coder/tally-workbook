// Small line icons drawn here so the app needs no icon package.
function Svg({ size = 18, children }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

export const IconSpeaker = (p) => (
  <Svg {...p}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7" /><path d="M19 6a8.5 8.5 0 0 1 0 12" /></Svg>
)
export const IconStop = (p) => (
  <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="2" /></Svg>
)
export const IconPause = (p) => (
  <Svg {...p}><line x1="9" y1="6" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="18" /></Svg>
)
export const IconPlay = (p) => (
  <Svg {...p}><path d="M8 5l11 7-11 7V5z" /></Svg>
)
export const IconShare = (p) => (
  <Svg {...p}><path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></Svg>
)
export const IconClose = (p) => (
  <Svg {...p}><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></Svg>
)
export const IconInfo = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><line x1="12" y1="11" x2="12" y2="16" /><line x1="12" y1="8" x2="12" y2="8.01" /></Svg>
)
export const IconLock = (p) => (
  <Svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>
)
export const IconBack = (p) => (
  <Svg {...p}><polyline points="15 6 9 12 15 18" /></Svg>
)
export const IconLogout = (p) => (
  <Svg {...p}><path d="M14 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-2" /><line x1="9" y1="12" x2="21" y2="12" /><polyline points="18 9 21 12 18 15" /></Svg>
)
export const IconPlus = (p) => (
  <Svg {...p}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></Svg>
)
export const IconPin = (p) => (
  <Svg {...p}><path d="M9 4h6l-1 6 3 3H7l3-3z" /><line x1="12" y1="13" x2="12" y2="20" /></Svg>
)
export const IconArchive = (p) => (
  <Svg {...p}><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" /><line x1="10" y1="12" x2="14" y2="12" /></Svg>
)
export const IconRestore = (p) => (
  <Svg {...p}><path d="M4 12a8 8 0 1 0 3-6.2" /><polyline points="4 4 4 9 9 9" /></Svg>
)
export const IconTrash = (p) => (
  <Svg {...p}><line x1="4" y1="7" x2="20" y2="7" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></Svg>
)
export const IconPaste = (p) => (
  <Svg {...p}><rect x="6" y="5" width="12" height="16" rx="2" /><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" /><line x1="9" y1="11" x2="15" y2="11" /><line x1="9" y1="15" x2="13" y2="15" /></Svg>
)
export const IconFile = (p) => (
  <Svg {...p}><path d="M7 3h7l4 4v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><polyline points="14 3 14 7 18 7" /></Svg>
)
export const IconImport = (p) => (
  <Svg {...p}><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /><line x1="12" y1="3" x2="12" y2="15" /><polyline points="8 11 12 15 16 11" /></Svg>
)
export const IconSort = (p) => (
  <Svg {...p}><line x1="4" y1="7" x2="13" y2="7" /><line x1="4" y1="12" x2="10" y2="12" /><line x1="4" y1="17" x2="7" y2="17" /><line x1="18" y1="6" x2="18" y2="18" /><polyline points="15 15 18 18 21 15" /></Svg>
)
export const IconCopy = (p) => (
  <Svg {...p}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></Svg>
)
export const IconAsk = (p) => (
  <Svg {...p}><path d="M4 5h16v11H9l-5 4z" /><path d="M10 9a2 2 0 1 1 2.5 1.9c-.3.1-.5.4-.5.7v.4" /><line x1="12" y1="14" x2="12" y2="14.01" /></Svg>
)
export const IconBot = (p) => (
  <Svg {...p}><rect x="4" y="8" width="16" height="11" rx="3" /><line x1="12" y1="4" x2="12" y2="8" /><circle cx="12" cy="3.5" r="0.5" /><line x1="9" y1="13" x2="9" y2="13.01" /><line x1="15" y1="13" x2="15" y2="13.01" /><path d="M9.5 16.2h5" /></Svg>
)
export const IconFolder = (p) => (
  <Svg {...p}><path d="M4 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /></Svg>
)
export const IconEdit = (p) => (
  <Svg {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><line x1="13.5" y1="6.5" x2="17.5" y2="10.5" /></Svg>
)
