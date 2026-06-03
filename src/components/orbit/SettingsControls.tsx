import React from 'react'

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: 8,
      letterSpacing: '0.22em',
      color: 'var(--text-muted)',
      textTransform: 'uppercase',
      margin: '10px 0 8px',
    }}>
      {children}
    </div>
  )
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      padding: '12px 0',
      borderBottom: '1px solid var(--border)',
      cursor: 'pointer',
    }}>
      <span style={{
        fontSize: 10,
        letterSpacing: '0.12em',
        color: 'var(--text-secondary)',
        textTransform: 'uppercase',
      }}>
        {label}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        style={{
          width: 36,
          height: 18,
          accentColor: 'var(--accent-teal)',
          cursor: 'pointer',
        }}
      />
    </label>
  )
}

export function NumberSlider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  displayValue,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix?: string
  displayValue?: string
  onChange: (value: number) => void
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 9, letterSpacing: '0.16em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          {label}
        </span>
        <span style={{ fontSize: 9, color: 'var(--accent-teal)', fontVariantNumeric: 'tabular-nums' }}>
          {displayValue ?? `${value}${suffix ?? ''}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        style={{ width: '100%', accentColor: 'var(--accent-teal)' }}
      />
    </label>
  )
}

export function TextSettingInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: '9px 0' }}>
      <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
        {label}
      </span>
      <input
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.currentTarget.value)}
        style={{
          width: '100%',
          height: 32,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--app-bg-base, var(--bg-base))',
          color: 'var(--text-primary)',
          fontFamily: 'inherit',
          fontSize: 10,
          padding: '0 10px',
          outline: 'none',
        }}
      />
    </label>
  )
}
