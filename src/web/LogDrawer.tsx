import { useCallback, useState } from 'react'
import { fetchLogs } from './api'
import { levelClass } from './logLevel'
import type { LogEntry, LogError, LogField } from './types'
import { usePoll } from './usePoll'

// One log at a time via tabs (LOG-2). Mounted only while the drawer is open, so
// it polls logs (~2s) only for open rows. All panes stay in the DOM (toggled by
// `hidden`) so each keeps its own scroll position; React keys entries by index,
// so a growing log only appends nodes and doesn't yank scroll (DASH-5).
//
// Dual mode tabs: BE (default) / FE / launch.
// Single mode tabs: server (default) / launch.
const DUAL_TABS = [
  { key: 'be', label: 'BE' },
  { key: 'fe', label: 'FE' },
  { key: 'up', label: 'launch' },
] as const

const SINGLE_TABS = [
  { key: 'server', label: 'server' },
  { key: 'up', label: 'launch' },
] as const

type DualTabKey = (typeof DUAL_TABS)[number]['key']
type SingleTabKey = (typeof SINGLE_TABS)[number]['key']
type TabKey = DualTabKey | SingleTabKey

function Fields({ fields }: { fields: LogField[] }) {
  return (
    <>
      {fields.map((f) => (
        <span key={f.key} className="kv">
          <span className="k">{f.key}=</span>
          <span className="v">{f.value}</span>
        </span>
      ))}
    </>
  )
}

function ErrorBlock({ err }: { err: LogError }) {
  return (
    <div className="err">
      <div className="err-head">
        <span className="err-label">{err.label}:</span> {err.head}
      </div>
      {err.stack.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stack frames can repeat
        <div key={i} className="err-frame">
          {line}
        </div>
      ))}
      {err.fields.length > 0 && (
        <div className="err-fields">
          <Fields fields={err.fields} />
        </div>
      )}
    </div>
  )
}

// A pino entry is three columns (time, level, body); the body wraps on its own,
// so a long message keeps a hanging indent under itself.
function Entry({ entry }: { entry: LogEntry }) {
  if (entry.kind === 'text') {
    return (
      <div className={`ll text${entry.tone ? ` tone-${entry.tone}` : ''}`}>{entry.text || ' '}</div>
    )
  }
  if (entry.kind === 'tagged') {
    return (
      <div className="ll tagged">
        <span className="ts">{entry.time}</span>
        <span className="tag">{entry.tag}</span>
        <span className="body">
          {entry.scope && <span className="scope">{entry.scope}</span>}
          {entry.text}
        </span>
      </div>
    )
  }
  return (
    <div className={`ll pino ${levelClass(entry.level)}`}>
      <span className="ts">{entry.time}</span>
      <span className="lvl">{entry.level}</span>
      <span className="body">
        <span className="msg">{entry.msg}</span>
        <Fields fields={entry.fields} />
        {entry.errors.map((err, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a cause chain has no ids
          <ErrorBlock key={i} err={err} />
        ))}
      </span>
    </div>
  )
}

export function LogDrawer({ name, mode }: { name: string; mode: 'dual' | 'single' }) {
  const tabs = mode === 'single' ? SINGLE_TABS : DUAL_TABS
  const [tab, setTab] = useState<TabKey>(tabs[0].key)
  const { data } = usePoll(
    useCallback(() => fetchLogs(name), [name]),
    2000,
  )
  const logs: Partial<Record<TabKey, LogEntry[]>> = data ?? {}
  return (
    <div className="drawer">
      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab${tab === t.key ? ' active' : ''}`}
            onClick={() => setTab(t.key as TabKey)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.key} className="logpane" hidden={tab !== t.key}>
          {(logs[t.key] ?? []).map((entry, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: log lines have no ids; index keeps appends cheap
            <Entry key={i} entry={entry} />
          ))}
        </div>
      ))}
    </div>
  )
}
