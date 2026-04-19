import { startTransition, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as isAutostartEnabled,
} from '@tauri-apps/plugin-autostart'
import './App.css'

type AppSettings = {
  providerName: string
  baseUrl: string
  apiKey: string
  model: string
  sourceLanguage: string
  targetLanguage: string
  autostart: boolean
}

type TranslateResponse = {
  translation: string
}

type ConnectivityResult = {
  ok: boolean
  latencyMs: number
  message: string
}

type SelectionFeatureStatus = {
  status: string
  note: string
}

const defaultSettings: AppSettings = {
  providerName: 'OpenAI Compatible',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4.1-mini',
  sourceLanguage: 'English',
  targetLanguage: 'Chinese (Simplified)',
  autostart: false,
}

const isTauriRuntime = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

function App() {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [input, setInput] = useState('serendipity')
  const [translation, setTranslation] = useState('')
  const [status, setStatus] = useState('Ready')
  const [selectionStatus, setSelectionStatus] = useState<SelectionFeatureStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const nativeRuntime = useMemo(() => isTauriRuntime(), [])

  useEffect(() => {
    let cancelled = false

    queueMicrotask(() => {
      void (async () => {
        if (!nativeRuntime) {
          const local = window.localStorage.getItem('yidrop-settings')
          if (local) {
            try {
              const parsed = JSON.parse(local) as AppSettings
              if (!cancelled) {
                startTransition(() => {
                  setSettings({ ...defaultSettings, ...parsed })
                })
              }
            } catch {
              if (!cancelled) {
                startTransition(() => {
                  setStatus('Local settings could not be parsed.')
                })
              }
            }
          }
          return
        }

        try {
          const stored = await invoke<AppSettings>('load_settings')
          const auto = await isAutostartEnabled().catch(() => stored.autostart)
          const feature = await invoke<SelectionFeatureStatus>('selection_feature_status')
          if (cancelled) {
            return
          }
          startTransition(() => {
            setSettings({ ...defaultSettings, ...stored, autostart: auto })
            setSelectionStatus(feature)
            setStatus('Native configuration loaded.')
          })
        } catch (error) {
          if (!cancelled) {
            startTransition(() => {
              setStatus(formatError(error, 'Failed to load native settings.'))
            })
          }
        }
      })()
    })

    return () => {
      cancelled = true
    }
  }, [nativeRuntime])

  async function persistSettings(nextSettings: AppSettings) {
    if (!nativeRuntime) {
      window.localStorage.setItem('yidrop-settings', JSON.stringify(nextSettings))
      setSettings(nextSettings)
      return
    }

    await invoke<AppSettings>('save_settings', { settings: nextSettings })
    if (nextSettings.autostart) {
      await enableAutostart()
    } else {
      await disableAutostart()
    }
    const auto = await isAutostartEnabled().catch(() => nextSettings.autostart)
    setSettings({ ...nextSettings, autostart: auto })
  }

  async function handleSaveSettings() {
    setSaving(true)
    try {
      await persistSettings(settings)
      setStatus('Settings saved.')
    } catch (error) {
      setStatus(formatError(error, 'Failed to save settings.'))
    } finally {
      setSaving(false)
    }
  }

  async function handleTestConnection() {
    setTesting(true)
    try {
      if (!nativeRuntime) {
        setStatus('Connection test requires the desktop runtime.')
        return
      }
      const result = await invoke<ConnectivityResult>('test_connection', { settings })
      setStatus(`Connection OK in ${result.latencyMs} ms: ${result.message}`)
    } catch (error) {
      setStatus(formatError(error, 'Connection test failed.'))
    } finally {
      setTesting(false)
    }
  }

  async function handleTranslate(event?: FormEvent) {
    event?.preventDefault()

    const text = input.trim()
    if (!text) {
      setStatus('Enter text before translating.')
      return
    }

    setBusy(true)
    setStatus('Translating...')
    try {
      if (!nativeRuntime) {
        setTranslation('Desktop runtime not detected. Open this project with Tauri to call the configured provider.')
        setStatus('Translation is available in the desktop runtime.')
        return
      }

      const result = await invoke<TranslateResponse>('translate_text', {
        request: {
          settings,
          text,
        },
      })
      setTranslation(result.translation)
      setStatus('Translation complete.')
    } catch (error) {
      setStatus(formatError(error, 'Translation failed.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell">
      <section className="panel hero-panel">
        <div className="eyebrow">YiDrop</div>
        <h1>Lightweight LLM translator for Windows and macOS.</h1>
        <p className="lead">
          Type a word or sentence, send it through your configured text model, and keep the desktop app minimal.
        </p>

        <div className="feature-grid">
          <article>
            <span>Main input</span>
            <strong>Translate typed English text</strong>
            <p>Single input field, one action, one result panel.</p>
          </article>
          <article>
            <span>Provider control</span>
            <strong>Base URL, API key, model</strong>
            <p>Compatible with OpenAI-style chat completion providers.</p>
          </article>
          <article>
            <span>Desktop hooks</span>
            <strong>Autostart + tray</strong>
            <p>Autostart is wired. The tray is initialized from the native shell.</p>
          </article>
        </div>

        <div className="status-box">
          <div>
            <span className="status-label">Status</span>
            <strong>{status}</strong>
          </div>
          <div>
            <span className="status-label">Selection overlay</span>
            <strong>{selectionStatus?.status ?? 'scaffolded'}</strong>
            <p>{selectionStatus?.note ?? 'Native selection capture is the next implementation slice.'}</p>
          </div>
        </div>
      </section>

      <section className="panel workspace-panel">
        <form className="translator-card" onSubmit={handleTranslate}>
          <div className="section-head">
            <div>
              <span className="section-tag">Translate</span>
              <h2>Input</h2>
            </div>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? 'Translating...' : 'Translate'}
            </button>
          </div>
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Enter an English word or sentence"
            rows={8}
          />
        </form>

        <div className="translator-card result-card">
          <div className="section-head">
            <div>
              <span className="section-tag">Result</span>
              <h2>Output</h2>
            </div>
            <button
              className="ghost-button"
              type="button"
              disabled={!translation}
              onClick={() => void navigator.clipboard.writeText(translation)}
            >
              Copy
            </button>
          </div>
          <div className="result-surface">{translation || 'Translation output will appear here.'}</div>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="section-head settings-head">
          <div>
            <span className="section-tag">Settings</span>
            <h2>Provider</h2>
          </div>
          <div className="settings-actions">
            <button className="ghost-button" type="button" onClick={handleTestConnection} disabled={testing}>
              {testing ? 'Testing...' : 'Test API'}
            </button>
            <button className="primary-button" type="button" onClick={handleSaveSettings} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>

        <div className="settings-grid">
          <label>
            <span>Provider</span>
            <input
              value={settings.providerName}
              onChange={(event) => setSettings((current) => ({ ...current, providerName: event.target.value }))}
            />
          </label>
          <label>
            <span>Model</span>
            <input
              value={settings.model}
              onChange={(event) => setSettings((current) => ({ ...current, model: event.target.value }))}
            />
          </label>
          <label className="span-2">
            <span>Base URL</span>
            <input
              value={settings.baseUrl}
              onChange={(event) => setSettings((current) => ({ ...current, baseUrl: event.target.value }))}
            />
          </label>
          <label className="span-2">
            <span>API key</span>
            <input
              type="password"
              value={settings.apiKey}
              onChange={(event) => setSettings((current) => ({ ...current, apiKey: event.target.value }))}
            />
          </label>
          <label>
            <span>Source language</span>
            <input
              value={settings.sourceLanguage}
              onChange={(event) => setSettings((current) => ({ ...current, sourceLanguage: event.target.value }))}
            />
          </label>
          <label>
            <span>Target language</span>
            <input
              value={settings.targetLanguage}
              onChange={(event) => setSettings((current) => ({ ...current, targetLanguage: event.target.value }))}
            />
          </label>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.autostart}
            onChange={(event) => setSettings((current) => ({ ...current, autostart: event.target.checked }))}
          />
          <div>
            <strong>Launch at system startup</strong>
            <p>Requires the desktop runtime. The autostart plugin is already integrated.</p>
          </div>
        </label>
      </section>
    </div>
  )
}

function formatError(error: unknown, fallback: string) {
  if (typeof error === 'string') {
    return error
  }

  if (error && typeof error === 'object' && 'toString' in error) {
    const value = error.toString()
    if (value && value !== '[object Object]') {
      return value
    }
  }

  return fallback
}

export default App
