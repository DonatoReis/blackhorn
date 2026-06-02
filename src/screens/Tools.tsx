import React, { useEffect, useMemo, useRef, useState } from 'react'
import { HexIcon } from '../components/orbit/HexIcon'
import { InstallButton, STATUS_CONFIG, TOOL_GROUPS } from '../features/tools/toolUi'
import { useTools } from '../hooks/useTools'
import { formatTauriError, orbit, type ToolDiagnosticResult } from '../lib/tauri'
import type { ToolInfo } from '../lib/tauri'

export function Tools() {
  const { tools, downloading, errors, registryError, loading, refresh, downloadTools } = useTools()
  const [resolvedPath, setResolvedPath] = useState<string>('')
  const [expandedTool, setExpandedTool] = useState<string | null>(null)
  const [repairing, setRepairing] = useState(false)
  const [diagnostic, setDiagnostic] = useState<ToolDiagnosticResult | null>(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [updatingTool, setUpdatingTool] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const delayedActionTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])

  const formatError = (err: unknown) => formatTauriError(err)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      delayedActionTimersRef.current.forEach(clearTimeout)
      delayedActionTimersRef.current = []
    }
  }, [])

  function scheduleDelayedAction(action: () => void, delayMs: number) {
    const timer = setTimeout(() => {
      delayedActionTimersRef.current = delayedActionTimersRef.current.filter(t => t !== timer)
      if (mountedRef.current) action()
    }, delayMs)
    delayedActionTimersRef.current.push(timer)
  }

  useEffect(() => {
    let cancelled = false
    orbit.checkToolsFull().then(r => {
      if (cancelled) return
      setResolvedPath(r?.resolved_path ?? '')
    }).catch(err => {
      if (cancelled) return
      setResolvedPath('')
      setActionError(prev => prev ?? `Tool path unavailable: ${formatError(err)}`)
    })
    return () => {
      cancelled = true
    }
  }, [tools])

  const handleRepair = async () => {
    setRepairing(true)
    setActionError(null)
    try {
      await orbit.repairTools()
    } catch (err) {
      if (mountedRef.current) setActionError(`Repair failed: ${formatError(err)}`)
    } finally {
      if (mountedRef.current) {
        scheduleDelayedAction(() => { setRepairing(false); void refresh() }, 1000)
      }
    }
  }

  const handleUpdateTool = async (toolId: string) => {
    setUpdatingTool(toolId)
    setActionError(null)
    try {
      await orbit.updateTool(toolId)
    } catch (err) {
      if (mountedRef.current) setActionError(`Update ${toolId} failed: ${formatError(err)}`)
    } finally {
      if (mountedRef.current) {
        scheduleDelayedAction(() => { setUpdatingTool(null); void refresh() }, 500)
      }
    }
  }

  const handleDiagnostic = async () => {
    setDiagLoading(true)
    setActionError(null)
    try {
      const result = await orbit.toolDiagnostic()
      if (!mountedRef.current) return
      setDiagnostic(result)
    } catch (err) {
      if (mountedRef.current) setActionError(`Diagnostic failed: ${formatError(err)}`)
    } finally {
      if (mountedRef.current) setDiagLoading(false)
    }
  }

  const handleDownloadTools = async (toolIds: string[]) => {
    setActionError(null)
    try {
      await downloadTools(toolIds)
    } catch (err) {
      if (mountedRef.current) setActionError(`Install failed: ${formatError(err)}`)
    }
  }

  const handleCopyText = async (text: string) => {
    setActionError(null)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
      await navigator.clipboard.writeText(text)
    } catch (err) {
      if (mountedRef.current) setActionError(`Copy failed: ${formatError(err)}`)
    }
  }

  const anyInstalling = Object.keys(downloading).length > 0
  const toolStats = useMemo(() => {
    const grouped: Record<string, ToolInfo[]> = {}
    let installed = 0
    let outdated = 0
    const pendingToolIds: string[] = []

    for (const tool of tools) {
      if (tool.status === 'installed') installed += 1
      else pendingToolIds.push(tool.id)
      if (tool.status === 'outdated') outdated += 1

      const group = TOOL_GROUPS[tool.id] ?? 'OUTROS'
      grouped[group] = grouped[group] ?? []
      grouped[group].push(tool)
    }

    const total = tools.length || 1
    return {
      grouped,
      installed,
      outdated,
      pendingToolIds,
      pct: Math.round(installed / total * 100),
    }
  }, [tools])

  return (
    <div style={{ flex: 1, overflowY: 'auto', background: 'var(--app-bg-base, var(--bg-base))', padding: '24px 32px' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24 }}>

        {/* ── Header ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '0.05em' }}>
              Tool Registry
            </div>
            <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 3, letterSpacing: '0.1em' }}>
              {toolStats.installed}/{tools.length} INSTALLED
            </div>
          </div>

          <div style={{ flex: 1, height: 4, background: 'var(--app-bg-muted, var(--bg-muted))', borderRadius: 2, overflow: 'hidden', margin: '0 8px' }}>
            <div style={{
              height: '100%', width: `${toolStats.pct}%`,
              background: 'var(--accent-teal)',
              boxShadow: '0 0 8px var(--accent-teal)',
              borderRadius: 2, transition: 'width 0.5s ease-out',
            }} />
          </div>

          <span style={{ fontSize: 10, color: 'var(--accent-teal)', fontWeight: 500, width: 36, textAlign: 'right' }}>
            {toolStats.pct}%
          </span>

          <div style={{ display: 'flex', gap: 6 }}>
            {toolStats.pendingToolIds.length > 0 && !anyInstalling && (
              <button type="button" className="tool-install-btn"
                onClick={() => handleDownloadTools(toolStats.pendingToolIds)}
                style={{
                  padding: '5px 12px', borderRadius: 100,
                  background: 'rgba(0,200,204,0.08)',
                  border: '1px solid rgba(0,200,204,0.25)',
                  cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--accent-teal)', textTransform: 'uppercase',
                }}>INSTALL ALL</button>
            )}
            {(toolStats.outdated > 0 || toolStats.pendingToolIds.length > 0) && !anyInstalling && (
              <button type="button" onClick={handleRepair} disabled={repairing}
                style={{
                  padding: '5px 12px', borderRadius: 100,
                  background: 'rgba(245,166,35,0.08)',
                  border: '1px solid rgba(245,166,35,0.25)',
                  cursor: repairing ? 'default' : 'pointer', fontFamily: 'inherit',
                  fontSize: 8, letterSpacing: '0.12em',
                  color: 'var(--medium)', textTransform: 'uppercase',
                }}>{repairing ? 'REPAIRING…' : 'REPAIR'}</button>
            )}
            <button type="button" onClick={handleDiagnostic} disabled={diagLoading}
              style={{
                padding: '5px 10px', borderRadius: 100,
                background: 'transparent',
                border: '1px solid var(--border)',
                cursor: diagLoading ? 'default' : 'pointer', fontFamily: 'inherit',
                fontSize: 8, letterSpacing: '0.1em',
                color: 'var(--text-muted)', textTransform: 'uppercase',
              }}>{diagLoading ? '…' : '⚙ DIAGNOSTIC'}</button>
            <button type="button" onClick={() => refresh()}
              style={{
                padding: '5px 10px', borderRadius: 100,
                background: 'transparent',
                border: '1px solid var(--border)',
                cursor: 'pointer', fontFamily: 'inherit',
                fontSize: 8, letterSpacing: '0.1em',
                color: 'var(--text-muted)', textTransform: 'uppercase',
              }}>↺ REFRESH</button>
          </div>
        </div>

        {(actionError || registryError) && (
          <div style={{
            padding: '8px 12px',
            borderRadius: 6,
            background: 'rgba(255,59,48,0.07)',
            border: '1px solid rgba(255,59,48,0.22)',
            color: 'var(--critical)',
            fontSize: 8,
            letterSpacing: '0.05em',
            wordBreak: 'break-word',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}>
            <span style={{ flex: 1 }}>⚑ {actionError ?? `Tool registry unavailable: ${registryError}`}</span>
            <button
              type="button"
              onClick={() => {
                setActionError(null)
                if (registryError) void refresh()
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--critical)',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: 11,
              }}
            >
              ×
            </button>
          </div>
        )}

        {/* ── Grupos ── */}
        {tools.length === 0 && (
          <div style={{
            padding: '28px 18px',
            border: '1px solid var(--border)',
            borderRadius: 6,
            background: 'var(--app-bg-surface, var(--bg-surface))',
            color: 'var(--text-muted)',
            fontSize: 9,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            textAlign: 'center',
          }}>
            {loading ? 'Checking tool registry...' : registryError ? `Tool registry unavailable: ${registryError}` : 'Tool registry unavailable'}
            {!loading && (
              <button
                type="button"
                className="tool-install-btn"
                onClick={() => refresh()}
                style={{
                  display: 'block',
                  margin: '14px auto 0',
                  padding: '6px 14px',
                  borderRadius: 100,
                  border: '1px solid rgba(0,200,204,0.25)',
                  background: 'rgba(0,200,204,0.08)',
                  color: 'var(--accent-teal)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 8,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                }}
              >
                Retry
              </button>
            )}
          </div>
        )}

        {Object.entries(toolStats.grouped).map(([group, groupTools]) => (
          <div key={group}>
            <div style={{
              fontSize: 8, letterSpacing: '0.22em', color: 'var(--text-muted)',
              textTransform: 'uppercase', marginBottom: 6, paddingLeft: 2,
            }}>{group}</div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {groupTools.map(tool => {
                const sc = STATUS_CONFIG[tool.status] ?? STATUS_CONFIG.missing
                const isMissing = tool.status !== 'installed'
                const progress = downloading[tool.id]
                const errMsg = errors[tool.id]
                const isInstalling = progress !== undefined

                return (
                  <div key={tool.id}>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '10px 14px',
                      background: isInstalling
                        ? 'rgba(230,92,0,0.05)'
                        : isMissing ? 'rgba(230,92,0,0.06)' : 'var(--app-bg-surface, var(--bg-surface))',
                      border: `1px solid ${
                        isInstalling ? 'rgba(230,92,0,0.45)'
                          : isMissing ? 'rgba(230,92,0,0.18)'
                          : 'var(--border)'
                      }`,
                      borderRadius: 6,
                      backgroundImage: isMissing && !isInstalling
                        ? 'repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(230,92,0,0.035) 6px, rgba(230,92,0,0.035) 12px)'
                        : 'none',
                      transition: 'background 0.2s, border-color 0.2s',
                    }}>
                      <HexIcon size={30} borderColor={isInstalling ? 'var(--accent-orange)' : sc.color} active={isMissing}>
                        <span style={{ fontSize: 9, color: isMissing ? 'var(--accent-orange)' : 'var(--text-secondary)' }}>⬡</span>
                      </HexIcon>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{
                            fontSize: 11, fontWeight: 500,
                            color: isInstalling ? 'var(--accent-orange)'
                              : isMissing ? 'rgba(230,130,0,0.85)'
                              : 'var(--text-primary)',
                          }}>{tool.name}</span>
                          {tool.version && (
                            <span style={{
                              fontSize: 7, color: tool.status === 'outdated' ? 'var(--medium)' : 'var(--text-muted)',
                              padding: '1px 5px', borderRadius: 3,
                              background: tool.status === 'outdated' ? 'rgba(245,166,35,0.1)' : 'transparent',
                              border: tool.status === 'outdated' ? '1px solid rgba(245,166,35,0.25)' : 'none',
                            }}>
                              v{tool.version}
                              {tool.min_version && tool.status === 'outdated' && ` (min: v${tool.min_version})`}
                            </span>
                          )}
                          {tool.status === 'installed' && tool.min_version && !tool.version && (
                            <span style={{ fontSize: 7, color: 'var(--text-muted)' }}>min v{tool.min_version}</span>
                          )}
                          {isInstalling && (
                            <span style={{
                              fontSize: 8, letterSpacing: '0.15em',
                              color: 'var(--accent-orange)', textTransform: 'uppercase',
                              animation: 'pulse-orange 1s ease-in-out infinite',
                            }}>INSTALLING…</span>
                          )}
                        </div>
                        <div style={{
                          fontSize: 8, color: 'var(--text-muted)', marginTop: 2,
                          display: 'flex', alignItems: 'center', gap: 8,
                        }}>
                          <span style={{ letterSpacing: '0.1em', textTransform: 'uppercase' }}>{tool.description}</span>
                          {tool.resolved_path && (
                            <span
                              title={tool.resolved_path}
                              style={{ color: 'var(--accent-teal)', cursor: 'help', fontSize: 7 }}
                            >● {tool.resolved_path.split('/').slice(-2).join('/')}</span>
                          )}
                        </div>
                      </div>

                      {/* badge de status (oculto enquanto instala) */}
                      {!isInstalling && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                          <div style={{
                            width: 5, height: 5, borderRadius: '50%',
                            background: sc.dot, boxShadow: `0 0 5px ${sc.dot}`,
                          }} />
                          <span style={{
                            fontSize: 8, letterSpacing: '0.1em',
                            color: sc.color, textTransform: 'uppercase', fontWeight: 500,
                          }}>{sc.label}</span>
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {tool.install_hint && isMissing && !isInstalling && (
                          <button type="button"
                            title={`Copy install command:\n${tool.install_hint}`}
                            onClick={() => handleCopyText(tool.install_hint!)}
                            style={{
                              padding: '3px 7px', borderRadius: 4,
                              border: '1px solid var(--border)', background: 'transparent',
                              cursor: 'pointer', fontFamily: 'inherit',
                              fontSize: 7, color: 'var(--text-muted)',
                            }}>COPY CMD</button>
                        )}
                        {tool.docs_url && (
                          <button type="button"
                            title={`Open docs: ${tool.docs_url}`}
                            onClick={() => window.open(tool.docs_url, '_blank')}
                            style={{
                              padding: '3px 7px', borderRadius: 4,
                              border: '1px solid var(--border)', background: 'transparent',
                              cursor: 'pointer', fontFamily: 'inherit',
                              fontSize: 7, color: 'var(--text-muted)',
                            }}>DOCS</button>
                        )}
                        {/* Update individual para ferramentas instaladas/outdated */}
                        {tool.status === 'installed' && !isInstalling && (
                          <button type="button"
                            title="Update to latest"
                            disabled={updatingTool === tool.id}
                            onClick={() => handleUpdateTool(tool.id)}
                            style={{
                              padding: '3px 7px', borderRadius: 4,
                              border: '1px solid var(--border)', background: 'transparent',
                              cursor: updatingTool === tool.id ? 'default' : 'pointer', fontFamily: 'inherit',
                              fontSize: 7, color: updatingTool === tool.id ? 'var(--accent-teal)' : 'var(--text-muted)',
                            }}>{updatingTool === tool.id ? '…' : '↑ UPDATE'}</button>
                        )}
                        <InstallButton
                          tool={tool}
                          {...(progress === undefined ? {} : { progress })}
                          onInstall={() => handleDownloadTools([tool.id])}
                        />
                      </div>
                    </div>

                    {/* erro de instalação */}
                    {errMsg && (
                      <div style={{
                        marginTop: 3, padding: '4px 10px',
                        background: 'rgba(255,59,48,0.07)',
                        border: '1px solid rgba(255,59,48,0.2)',
                        borderRadius: '0 0 4px 4px',
                        fontSize: 8, color: 'var(--critical)',
                        letterSpacing: '0.04em', wordBreak: 'break-word',
                      }}>⚑ {errMsg}</div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {/* ── Diagnóstico ── */}
        {diagnostic && (
          <div style={{
            padding: '14px 16px', borderRadius: 6,
            background: 'var(--app-bg-surface, var(--bg-surface))', border: '1px solid var(--border)',
            display: 'flex', flexDirection: 'column', gap: 10,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 9, letterSpacing: '0.14em', color: 'var(--text-primary)', textTransform: 'uppercase', fontWeight: 500 }}>DIAGNOSTIC RESULT</span>
              <button type="button" onClick={() => setDiagnostic(null)}
                style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12 }}>×</button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div style={{
                padding: '6px 10px', borderRadius: 4,
                background: diagnostic.tools_dir_ok ? 'rgba(0,200,204,0.08)' : 'rgba(255,59,48,0.08)',
                border: `1px solid ${diagnostic.tools_dir_ok ? 'rgba(0,200,204,0.2)' : 'rgba(255,59,48,0.2)'}`,
                fontSize: 8, color: diagnostic.tools_dir_ok ? 'var(--accent-teal)' : 'var(--critical)',
              }}>
                {diagnostic.tools_dir_ok ? '✓ TOOLS DIR OK' : '⚑ TOOLS DIR NOT WRITABLE'}
              </div>
              <div style={{
                padding: '6px 10px', borderRadius: 4,
                background: 'var(--app-bg-elevated, var(--bg-elevated))', border: '1px solid var(--border)',
                fontSize: 8, color: 'var(--text-secondary)',
              }}>
                {diagnostic.system_tools.filter(t => t.managed).length}/{diagnostic.system_tools.length} MANAGED
              </div>
            </div>

            {diagnostic.perm_issues.length > 0 && (
              <div>
                <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--critical)', textTransform: 'uppercase', marginBottom: 4 }}>PERMISSION ISSUES</div>
                {diagnostic.perm_issues.map((issue, i) => (
                  <div key={i} style={{ fontSize: 8, color: 'var(--critical)', padding: '2px 0' }}>⚑ {issue}</div>
                ))}
              </div>
            )}

            {diagnostic.system_tools.filter(t => !t.managed).length > 0 && (
              <div>
                <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>EXTERNAL (not managed by ORBIT)</div>
                {diagnostic.system_tools.filter(t => !t.managed).map(t => (
                  <div key={t.name} style={{ fontSize: 8, color: 'var(--text-secondary)', padding: '2px 0', fontFamily: 'var(--app-mono-font-family)' }}>
                    <span style={{ color: 'var(--accent-orange)' }}>{t.name}</span> → {t.path}
                  </div>
                ))}
              </div>
            )}

            <div>
              <div style={{ fontSize: 7, letterSpacing: '0.12em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>TOOLS DIR</div>
              <code style={{ fontSize: 8, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{diagnostic.tools_dir}</code>
            </div>
          </div>
        )}

        {/* ── Nota ── */}
        <div style={{
          padding: '10px 14px',
          background: 'rgba(0,200,204,0.03)',
          border: '1px solid rgba(0,200,204,0.12)',
          borderRadius: 4, fontSize: 9,
          color: 'var(--text-muted)', lineHeight: 1.7,
        }}>
          <span style={{ color: 'var(--accent-teal)' }}>◈ </span>
          binários e shims → <code style={{ color: 'var(--text-secondary)' }}>~/.orbit/tools/</code> ·
          pacotes Python → <code style={{ color: 'var(--text-secondary)' }}>~/.orbit/tools/python/</code> ·
          Homebrew usado quando a ferramenta oficial publica fórmula.
          {resolvedPath && (
            <div style={{ marginTop: 6 }}>
              <span style={{ color: 'var(--accent-teal)' }}>◈ PATH do core: </span>
              <code style={{ color: 'var(--text-secondary)', wordBreak: 'break-all', fontSize: 8 }}>{resolvedPath}</code>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
