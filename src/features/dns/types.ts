export type DnsMode = "udp_scan" | "performance" | "udp_dot";
export type DnsRunStatus = "empty" | "loading" | "success" | "error";
export type DnsProtocol = "UDP" | "DoT";
export type DnsValidationErrorKey =
  | "validation.empty"
  | "validation.invalidUrl"
  | "validation.removeCredentials"
  | "validation.ipUnsupported"
  | "validation.tooLong"
  | "validation.missingDot"
  | "validation.emptyLabel"
  | "validation.labelTooLong"
  | "validation.labelHyphen"
  | "validation.invalidCharacters";

export interface DnsResolver {
  id: string;
  name: string;
  address: string;
  supportsUdp: boolean;
  supportsDot: boolean;
  dotHostname?: string | undefined;
}

export interface DnsFlags {
  ra: boolean;
  aa: boolean;
}

export interface DnsQueryResult {
  resolverId: string;
  resolverName: string;
  resolverAddress: string;
  protocol: DnsProtocol;
  domain: string;
  rcode: string;
  latencyMs: number;
  recordsA: string[];
  recordsAAAA: string[];
  cname: string[];
  flags: DnsFlags;
  errorType?: string | undefined;
  errorMessage?: string | undefined;
  alerts: string[];
  alertCodes: string[];
}

export interface DnsScanSummary {
  total: number;
  success: number;
  timeout: number;
  noResponse: number;
  divergent: number;
  errors: number;
  fastestResolver?: string | undefined;
  slowestResolver?: string | undefined;
  averageLatencyMs?: number | undefined;
  medianLatencyMs?: number | undefined;
}

export interface DnsScanResponse {
  domain: string;
  mode: "udp_scan";
  recordType: string;
  perspective: string;
  perspectiveCode: string;
  summary: DnsScanSummary;
  results: DnsQueryResult[];
}

export interface DnsBenchmarkResult {
  resolverId: string;
  resolverName: string;
  resolverAddress: string;
  domain: string;
  queries: number;
  samplesMs: number[];
  averageLatencyMs: number;
  medianLatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  timeoutCount: number;
  errorCount: number;
  rcode?: string | undefined;
  recordsA: string[];
  alerts: string[];
  alertCodes: string[];
}

export interface DnsBenchmarkResponse {
  domain: string;
  mode: "performance";
  recordType: string;
  queries: number;
  perspective: string;
  perspectiveCode: string;
  summary: DnsScanSummary;
  results: DnsBenchmarkResult[];
}

export interface DnsProtocolComparison {
  resolverId: string;
  resolverName: string;
  resolverAddress: string;
  dotHostname?: string | undefined;
  domain: string;
  udpLatencyMs?: number | undefined;
  dotLatencyMs?: number | undefined;
  differenceMs?: number | undefined;
  overheadPercent?: number | undefined;
  udpRcode?: string | undefined;
  dotRcode?: string | undefined;
  tlsStatus: string;
  errorType?: string | undefined;
  errorMessage?: string | undefined;
  alerts: string[];
  alertCodes: string[];
}

export interface DnsCompareResponse {
  domain: string;
  mode: "udp_dot";
  recordType: string;
  queries: number;
  perspective: string;
  perspectiveCode: string;
  technicalNote: string;
  technicalNoteCode: string;
  summary: DnsScanSummary;
  results: DnsProtocolComparison[];
}

export type DnsResponse = DnsScanResponse | DnsBenchmarkResponse | DnsCompareResponse;

export interface DnsRequestInput {
  domain: string;
  recordType: "A" | "AAAA";
  timeoutMs: number;
  queries?: number;
}
