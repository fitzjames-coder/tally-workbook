import { Component } from 'react'
import { STRINGS } from './lib/strings'

// Last line of defence: a crash shows a plain message instead of a blank screen.
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error('[tally-workbook]', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    const lang = document.documentElement.lang === 'de' ? 'de' : 'en'
    return <div className="login-page"><p className="login-page__foot" role="alert">{STRINGS[lang].errCrash}</p></div>
  }
}
