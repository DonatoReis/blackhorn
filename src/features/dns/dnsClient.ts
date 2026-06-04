import { orbit } from "../../lib/tauri";
import type { DnsRequestInput, DnsResolver, DnsResponse } from "./types";
import { normalizeDnsResponse, normalizeResolvers } from "./utils";

export async function listDnsResolvers(): Promise<DnsResolver[]> {
  return orbit.dnsResolvers().then(normalizeResolvers);
}

export async function runDnsScanUdp(input: DnsRequestInput): Promise<DnsResponse> {
  return orbit.dnsScanUdp(input).then(normalizeDnsResponse);
}

export async function runDnsBenchmark(input: DnsRequestInput): Promise<DnsResponse> {
  return orbit.dnsBenchmark(input).then(normalizeDnsResponse);
}

export async function runDnsUdpDot(input: DnsRequestInput): Promise<DnsResponse> {
  return orbit.dnsCompareUdpDot(input).then(normalizeDnsResponse);
}
