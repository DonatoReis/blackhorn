import { invoke } from "@tauri-apps/api/core";
import type { DnsRequestInput, DnsResolver, DnsResponse } from "./types";
import { normalizeDnsResponse, normalizeResolvers } from "./utils";

export async function listDnsResolvers(): Promise<DnsResolver[]> {
  return invoke<unknown>("dns_resolvers").then(normalizeResolvers);
}

export async function runDnsScanUdp(input: DnsRequestInput): Promise<DnsResponse> {
  return invoke<unknown>("dns_scan_udp", { input }).then(normalizeDnsResponse);
}

export async function runDnsBenchmark(input: DnsRequestInput): Promise<DnsResponse> {
  return invoke<unknown>("dns_benchmark", { input }).then(normalizeDnsResponse);
}

export async function runDnsUdpDot(input: DnsRequestInput): Promise<DnsResponse> {
  return invoke<unknown>("dns_compare_udp_dot", { input }).then(normalizeDnsResponse);
}
