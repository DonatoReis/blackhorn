import React from 'react'
import type { Asset, Finding, ScanProfile } from '../../lib/tauri'

interface RiskCoverageInput {
  profile: ScanProfile | string
  assets: Asset[]
  findings: Finding[]
  riskScore: number
}

interface RiskCoverageNoticeProps extends RiskCoverageInput {
  compact?: boolean
}

interface ProfileCoverage {
  label: string
  coverage: number
  color: string
  blindSpots: string[]
  nextActions: string[]
}

const STANDARD_COVERAGE: ProfileCoverage = {
  label: 'PADRAO',
  coverage: 84,
  color: 'var(--accent-teal)',
  blindSpots: ['Checks agressivos', 'Autenticacao', 'Validacao manual'],
  nextActions: ['Usar PROFUNDO para auditoria completa'],
}

const PROFILE_COVERAGE: Record<string, ProfileCoverage> = {
  passive: {
    label: 'PASSIVO',
    coverage: 32,
    color: 'var(--medium)',
    blindSpots: ['Portas e servicos expostos', 'HTTP probing e fingerprint ativo', 'Apps descobertos sem teste', 'IPs coletados sem validacao'],
    nextActions: ['Rodar FURTIVO nos subdominios/URLs descobertos', 'Rodar RAPIDO nos IPs para portas seguras'],
  },
  stealth: {
    label: 'FURTIVO',
    coverage: 52,
    color: 'var(--medium)',
    blindSpots: ['Cobertura lenta e parcial', 'Vulns dependentes de crawl amplo', 'Servicos filtrados por rate baixo'],
    nextActions: ['Promover assets criticos para RAPIDO', 'Repetir URLs sensiveis com SEGURO'],
  },
  fast: {
    label: 'RAPIDO',
    coverage: 66,
    color: 'var(--low)',
    blindSpots: ['Crawl profundo', 'Templates demorados', 'Validacoes de segunda ordem'],
    nextActions: ['Revisar findings e promover assets relevantes para SEGURO'],
  },
  safe_active: {
    label: 'SEGURO',
    coverage: 74,
    color: 'var(--accent-teal)',
    blindSpots: ['Ataques intrusivos', 'Auditoria profunda', 'Checks dependentes de autenticacao'],
    nextActions: ['Usar PADRAO/PROFUNDO quando a janela de teste permitir'],
  },
  standard: STANDARD_COVERAGE,
  deep: {
    label: 'PROFUNDO',
    coverage: 92,
    color: 'var(--accent-teal)',
    blindSpots: ['Autenticacao e contexto humano', 'Validacao manual final'],
    nextActions: ['Validar manualmente achados criticos/altos'],
  },
  aggressive: {
    label: 'AGRESSIVO',
    coverage: 95,
    color: 'var(--critical)',
    blindSpots: ['Autenticacao e contexto humano', 'Falsos negativos especificos de negocio'],
    nextActions: ['Validar manualmente impacto e escopo'],
  },
}

export function assessRiskCoverage({ profile, assets, findings, riskScore }: RiskCoverageInput) {
  const normalized = String(profile || 'standard').toLowerCase()
  const cfg = PROFILE_COVERAGE[normalized] ?? STANDARD_COVERAGE
  const hasAssets = assets.length > 0
  const highSignalFindings = findings.filter(finding => ['critical', 'high'].includes(finding.severity.toLowerCase())).length
  const limited = cfg.coverage < 75
  const lowObservedWithAssets = riskScore < 4 && hasAssets && limited
  const residual = lowObservedWithAssets
    ? 'RISCO RESIDUAL DESCONHECIDO'
    : limited
      ? 'COBERTURA PARCIAL'
      : 'COBERTURA AMPLA'
  const message = lowObservedWithAssets
    ? `Score baixo observado em perfil ${cfg.label}. Ele nao representa risco total do alvo porque ${assets.length} asset(s) foram mapeados sem todos os testes ativos.`
    : `Score calculado sobre evidencia normalizada pelo perfil ${cfg.label}. Achados fora desse perfil nao entram no numero ate serem verificados.`

  return {
    profile: normalized,
    label: cfg.label,
    coverage: cfg.coverage,
    color: cfg.color,
    limited,
    residual,
    message,
    blindSpots: cfg.blindSpots,
    nextActions: cfg.nextActions,
    highSignalFindings,
  }
}

export function RiskCoverageNotice({ profile, assets, findings, riskScore, compact = false }: RiskCoverageNoticeProps) {
  const coverage = assessRiskCoverage({ profile, assets, findings, riskScore })
  if (!coverage.limited) return null

  return (
    <section style={{
      border: `1px solid color-mix(in srgb, ${coverage.color} 28%, transparent)`,
      background: `linear-gradient(135deg, color-mix(in srgb, ${coverage.color} 8%, transparent), rgba(0,0,0,0.08)), var(--app-bg-surface, var(--bg-surface))`,
      borderRadius: 9,
      padding: compact ? '10px 12px' : '12px 16px',
      display: 'grid',
      gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'minmax(220px, 0.9fr) minmax(0, 1.1fr)',
      gap: compact ? 10 : 14,
      alignItems: 'center',
    }}>
      <div style={{ minWidth: 0 }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginBottom: 6,
        }}>
          <span style={{
            color: coverage.color,
            fontSize: 8,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
          }}>
            Score observado
          </span>
          <span style={{
            padding: '2px 7px',
            borderRadius: 100,
            border: `1px solid color-mix(in srgb, ${coverage.color} 34%, transparent)`,
            color: coverage.color,
            fontSize: 7,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
          }}>
            {coverage.residual}
          </span>
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: compact ? 8 : 9, lineHeight: 1.55 }}>
          {coverage.message}
        </div>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: compact ? 'minmax(0, 1fr)' : '86px minmax(0, 1fr)',
        gap: compact ? 8 : 12,
        alignItems: 'center',
        minWidth: 0,
      }}>
        <div style={{
          border: '1px solid var(--border)',
          borderRadius: 7,
          padding: '8px 9px',
          background: 'var(--app-bg-elevated, var(--bg-elevated))',
        }}>
          <div style={{ color: coverage.color, fontSize: 18, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
            {coverage.coverage}%
          </div>
          <div style={{ marginTop: 5, color: 'var(--text-muted)', fontSize: 7, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
            cobertura
          </div>
        </div>

        <div style={{ minWidth: 0, display: 'grid', gap: 7 }}>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {coverage.blindSpots.slice(0, compact ? 2 : 4).map(item => (
              <span key={item} style={{
                padding: '2px 6px',
                borderRadius: 100,
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
                fontSize: 7,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}>
                {item}
              </span>
            ))}
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 8, lineHeight: 1.45 }}>
            {coverage.nextActions.join(' · ')}
          </div>
        </div>
      </div>
    </section>
  )
}
