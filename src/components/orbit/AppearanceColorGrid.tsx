import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  COLOR_FIELDS,
  type AppSettings,
  type ColorKey,
} from '@/store/settings'
import { SectionLabel } from './SettingsControls'

interface AppearanceColorGridProps {
  colors: AppSettings['appearance']['colors']
  onColorChange: (key: ColorKey, value: string) => void
}

function isHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value)
}

function ColorTextInput({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  const valid = isHex(draft)

  useEffect(() => {
    setDraft(value)
  }, [value])

  function commit() {
    if (valid) {
      onCommit(draft)
    } else {
      setDraft(value)
    }
  }

  return (
    <input
      value={draft}
      spellCheck={false}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.stopPropagation()
          setDraft(value)
          e.currentTarget.blur()
        }
      }}
      style={{
        width: '100%',
        height: 26,
        borderRadius: 4,
        border: `1px solid ${valid ? 'var(--border)' : 'var(--critical)'}`,
        background: 'var(--app-bg-base, var(--bg-base))',
        color: valid ? 'var(--text-secondary)' : 'var(--critical)',
        fontFamily: 'inherit',
        fontSize: 9,
        padding: '0 7px',
        textTransform: 'uppercase',
      }}
    />
  )
}

export function AppearanceColorGrid({ colors, onColorChange }: AppearanceColorGridProps) {
  const { t } = useTranslation('settings')
  const groupedColors = useMemo(() => {
    return COLOR_FIELDS.reduce<Record<string, typeof COLOR_FIELDS>>((acc, field) => {
      const group = acc[field.group] ?? []
      group.push(field)
      acc[field.group] = group
      return acc
    }, {})
  }, [])

  return (
    <>
      {Object.entries(groupedColors).map(([group, fields]) => (
        <div key={group}>
          <SectionLabel>{t(`appearance.groups.${group}`)}</SectionLabel>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {fields.map(field => {
              const value = colors[field.key]
              return (
                <label
                  key={field.key}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(96px, 1fr) 34px 96px',
                    alignItems: 'center',
                    gap: 10,
                    minHeight: 38,
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <span style={{
                    fontSize: 9,
                    letterSpacing: '0.1em',
                    color: 'var(--text-secondary)',
                    textTransform: 'uppercase',
                  }}>
                    {field.label}
                  </span>
                  <input
                    type="color"
                    value={value}
                    onChange={(e) => onColorChange(field.key, e.currentTarget.value)}
                    style={{
                      width: 30,
                      height: 26,
                      border: '1px solid var(--border)',
                      background: 'transparent',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  />
                  <ColorTextInput
                    value={value}
                    onCommit={(nextValue) => onColorChange(field.key, nextValue)}
                  />
                </label>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}
