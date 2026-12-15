import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'
import AuthGate from './AuthGate.jsx'
import { KitsProvider } from './KitsContext.jsx'
import { LangProvider } from './lib/i18n.jsx'
import './index.css'
import './LoginScreen.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <LangProvider>
        <AuthGate>
          <KitsProvider>
            <App />
          </KitsProvider>
        </AuthGate>
      </LangProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
