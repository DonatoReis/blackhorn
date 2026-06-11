import { useEffect, useRef, useState } from 'react'
import { getNetworkTelemetry } from '../features/system/systemClient'
import type { NetworkTelemetry } from '../lib/tauri'

export interface NetworkSignal {
  rxBps: number
  txBps: number
  packetRate: number
  activity: number
  frequency: number
  signalQuality: number
  interfaces: string[]
  rssiDbm?: number
  noiseDbm?: number
  snrDb?: number
  channel?: string
  band?: string
  frequencyMhz?: number
  online: boolean
  latencyMs?: number
  dnsOk: boolean
  dnsLatencyMs?: number
  scanRxBytes: number
  scanTxBytes: number
}

const IDLE_SIGNAL: NetworkSignal = {
  rxBps: 0,
  txBps: 0,
  packetRate: 0,
  activity: 0.04,
  frequency: 0.16,
  signalQuality: 0.55,
  interfaces: [],
  online: false,
  dnsOk: false,
  scanRxBytes: 0,
  scanTxBytes: 0,
}
const NETWORK_TELEMETRY_SAMPLE_MS = 2_500

function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value))
}

function qualityFromWireless(rssi?: number, noise?: number, snr?: number) {
  const rssiQuality = rssi == null ? undefined : clamp((rssi + 92) / 57, 0.05, 1)
  const snrDb = snr ?? (rssi != null && noise != null ? rssi - noise : undefined)
  const snrQuality = snrDb == null ? undefined : clamp((snrDb - 8) / 34, 0.05, 1)
  if (rssiQuality != null && snrQuality != null) return clamp(rssiQuality * 0.58 + snrQuality * 0.42, 0.05, 1)
  return rssiQuality ?? snrQuality
}

function qualityFromLatency(latency?: number, online = false, hasInterface = false) {
  if (!online) return hasInterface ? 0.24 : 0.08
  if (latency == null) return hasInterface ? 0.58 : 0.42
  return clamp(1 - (latency - 18) / 280, 0.28, 0.82)
}

function activityFromThroughput(bytesPerSecond: number) {
  return clamp(Math.log10(1 + bytesPerSecond) / Math.log10(1 + 5_000_000), 0.04, 1)
}

function frequencyFromPackets(packetsPerSecond: number) {
  return clamp(Math.log10(1 + packetsPerSecond) / Math.log10(1 + 2_000), 0.12, 1)
}

function positiveDelta(current: number, previous: number) {
  return current >= previous ? current - previous : 0
}

function blend(prev: NetworkSignal, next: NetworkSignal): NetworkSignal {
  const a = 0.42
  return {
    ...next,
    rxBps: prev.rxBps * (1 - a) + next.rxBps * a,
    txBps: prev.txBps * (1 - a) + next.txBps * a,
    packetRate: prev.packetRate * (1 - a) + next.packetRate * a,
    activity: prev.activity * (1 - a) + next.activity * a,
    frequency: prev.frequency * (1 - a) + next.frequency * a,
    signalQuality: prev.signalQuality * (1 - a) + next.signalQuality * a,
  }
}

function optionalSignal<K extends keyof NetworkSignal>(
  key: K,
  value: NetworkSignal[K] | undefined
): Partial<NetworkSignal> {
  return value === undefined ? {} : { [key]: value } as Partial<NetworkSignal>
}

export function useNetworkTelemetry(enabled: boolean): NetworkSignal {
  const [signal, setSignal] = useState<NetworkSignal>(IDLE_SIGNAL)
  const previous = useRef<NetworkTelemetry | null>(null)
  const baseline = useRef<NetworkTelemetry | null>(null)

  useEffect(() => {
    if (!enabled) {
      previous.current = null
      baseline.current = null
      setSignal(s => blend(s, IDLE_SIGNAL))
      return
    }

    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | null = null

    function clearTimer() {
      if (!timer) return
      clearTimeout(timer)
      timer = null
    }

    function schedule(delayMs: number) {
      if (cancelled || document.hidden) return
      clearTimer()
      timer = setTimeout(() => { void sample() }, delayMs)
    }

    async function sample() {
      if (cancelled || document.hidden) return
      if (inFlight) {
        schedule(NETWORK_TELEMETRY_SAMPLE_MS)
        return
      }
      inFlight = true
      try {
        const current = await getNetworkTelemetry()
        if (cancelled) return

        const prev = previous.current
        previous.current = current
        if (!baseline.current) baseline.current = current
        const base = baseline.current

        const signalQuality = qualityFromWireless(
          current.wifi_rssi_dbm,
          current.wifi_noise_dbm,
          current.wifi_snr_db
        ) ?? qualityFromLatency(current.latency_ms, current.internet_online, current.interface_count > 0)
        const scanRxBytes = base ? positiveDelta(current.received_bytes, base.received_bytes) : 0
        const scanTxBytes = base ? positiveDelta(current.transmitted_bytes, base.transmitted_bytes) : 0

        if (!prev) {
          setSignal(s => blend(s, {
            ...IDLE_SIGNAL,
            signalQuality,
            interfaces: current.interfaces,
            ...optionalSignal('rssiDbm', current.wifi_rssi_dbm),
            ...optionalSignal('noiseDbm', current.wifi_noise_dbm),
            ...optionalSignal('snrDb', current.wifi_snr_db),
            ...optionalSignal('channel', current.wifi_channel),
            ...optionalSignal('band', current.wifi_band),
            ...optionalSignal('frequencyMhz', current.wifi_frequency_mhz),
            online: current.internet_online,
            ...optionalSignal('latencyMs', current.latency_ms),
            dnsOk: current.dns_ok,
            ...optionalSignal('dnsLatencyMs', current.dns_latency_ms),
            scanRxBytes,
            scanTxBytes,
          }))
          return
        }

        const elapsedSecs = Math.max(0.25, (current.sample_ms - prev.sample_ms) / 1000)
        const rxBps = positiveDelta(current.received_bytes, prev.received_bytes) / elapsedSecs
        const txBps = positiveDelta(current.transmitted_bytes, prev.transmitted_bytes) / elapsedSecs
        const packetRate = (
          positiveDelta(current.received_packets, prev.received_packets) +
          positiveDelta(current.transmitted_packets, prev.transmitted_packets)
        ) / elapsedSecs

        setSignal(s => blend(s, {
          rxBps,
          txBps,
          packetRate,
          activity: activityFromThroughput(rxBps + txBps),
          frequency: frequencyFromPackets(packetRate),
          signalQuality,
          interfaces: current.interfaces,
          ...optionalSignal('rssiDbm', current.wifi_rssi_dbm),
          ...optionalSignal('noiseDbm', current.wifi_noise_dbm),
          ...optionalSignal('snrDb', current.wifi_snr_db),
          ...optionalSignal('channel', current.wifi_channel),
          ...optionalSignal('band', current.wifi_band),
          ...optionalSignal('frequencyMhz', current.wifi_frequency_mhz),
          online: current.internet_online,
          ...optionalSignal('latencyMs', current.latency_ms),
          dnsOk: current.dns_ok,
          ...optionalSignal('dnsLatencyMs', current.dns_latency_ms),
          scanRxBytes,
          scanTxBytes,
        }))
      } catch {
        if (!cancelled) {
          setSignal(s => blend(s, IDLE_SIGNAL))
        }
      } finally {
        inFlight = false
        if (!cancelled) schedule(NETWORK_TELEMETRY_SAMPLE_MS)
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        clearTimer()
        return
      }
      void sample()
    }

    void sample()
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      cancelled = true
      clearTimer()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [enabled])

  return signal
}
