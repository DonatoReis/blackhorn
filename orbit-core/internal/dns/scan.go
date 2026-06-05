package dns

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"
)

const maxConcurrentResolverQueries = 8

func ScanUDP(ctx context.Context, req Request) (ScanResponse, error) {
	domain, err := NormalizeDomain(req.Domain)
	if err != nil {
		return ScanResponse{}, err
	}
	recordType := normalizeRecordType(req.RecordType)
	timeout := time.Duration(normalizeTimeoutMs(req.TimeoutMs)) * time.Millisecond
	resolvers := PublicResolvers()
	results := runResolverFanout(ctx, resolvers,
		func(resolver Resolver) QueryResult {
			return canceledQueryResult(resolver, ProtocolUDP, domain)
		},
		func(ctx context.Context, resolver Resolver) QueryResult {
			return queryOnce(ctx, resolver, ProtocolUDP, domain, recordType, timeout)
		},
	)
	annotateDivergence(results, recordType)

	return ScanResponse{
		Domain:          domain,
		Mode:            ModeUDPScan,
		RecordType:      recordType,
		Perspective:     PerspectiveNote,
		PerspectiveCode: PerspectiveLocalExecution,
		Summary:         summarizeQueryResults(results),
		Results:         results,
	}, nil
}

func BenchmarkResolvers(ctx context.Context, req Request) (BenchmarkResponse, error) {
	domain, err := NormalizeDomain(req.Domain)
	if err != nil {
		return BenchmarkResponse{}, err
	}
	recordType := normalizeRecordType(req.RecordType)
	queries := normalizeQueries(req.Queries)
	timeout := time.Duration(normalizeTimeoutMs(req.TimeoutMs)) * time.Millisecond
	resolvers := PublicResolvers()
	results := runResolverFanout(ctx, resolvers,
		func(resolver Resolver) BenchmarkResult {
			return canceledBenchmarkResult(resolver, domain, queries)
		},
		func(ctx context.Context, resolver Resolver) BenchmarkResult {
			return benchmarkResolver(ctx, resolver, domain, recordType, queries, timeout)
		},
	)
	sort.SliceStable(results, func(i, j int) bool {
		left := results[i]
		right := results[j]
		if len(left.SamplesMs) == 0 {
			return false
		}
		if len(right.SamplesMs) == 0 {
			return true
		}
		return left.AverageLatencyMs < right.AverageLatencyMs
	})

	return BenchmarkResponse{
		Domain:          domain,
		Mode:            ModePerformance,
		RecordType:      recordType,
		Queries:         queries,
		Perspective:     PerspectiveNote,
		PerspectiveCode: PerspectiveLocalExecution,
		Summary:         summarizeBenchmarkResults(results),
		Results:         results,
	}, nil
}

func CompareUDPDoT(ctx context.Context, req Request) (CompareResponse, error) {
	domain, err := NormalizeDomain(req.Domain)
	if err != nil {
		return CompareResponse{}, err
	}
	recordType := normalizeRecordType(req.RecordType)
	queries := normalizeQueries(req.Queries)
	timeout := time.Duration(normalizeTimeoutMs(req.TimeoutMs)) * time.Millisecond
	resolvers := PublicResolvers()
	results := runResolverFanout(ctx, resolvers,
		func(resolver Resolver) ProtocolComparison {
			return canceledProtocolComparison(resolver, domain)
		},
		func(ctx context.Context, resolver Resolver) ProtocolComparison {
			return compareResolver(ctx, resolver, domain, recordType, queries, timeout)
		},
	)
	sort.SliceStable(results, func(i, j int) bool {
		if results[i].DOTLatencyMs == nil {
			return false
		}
		if results[j].DOTLatencyMs == nil {
			return true
		}
		return *results[i].DOTLatencyMs < *results[j].DOTLatencyMs
	})

	return CompareResponse{
		Domain:            domain,
		Mode:              ModeUDPDoT,
		RecordType:        recordType,
		Queries:           queries,
		Perspective:       PerspectiveNote,
		PerspectiveCode:   PerspectiveLocalExecution,
		TechnicalNote:     DOTTechnicalNote,
		TechnicalNoteCode: TechnicalNoteDoTHandshake,
		Summary:           summarizeComparisonResults(results),
		Results:           results,
	}, nil
}

func runResolverFanout[T any](
	ctx context.Context,
	resolvers []Resolver,
	canceled func(Resolver) T,
	query func(context.Context, Resolver) T,
) []T {
	results := make([]T, len(resolvers))
	var wg sync.WaitGroup
	slots := make(chan struct{}, maxConcurrentResolverQueries)
	for idx, resolver := range resolvers {
		if !acquireResolverSlot(ctx, slots) {
			results[idx] = canceled(resolver)
			continue
		}
		wg.Add(1)
		go func(idx int, resolver Resolver) {
			defer wg.Done()
			defer releaseResolverSlot(slots)
			results[idx] = query(ctx, resolver)
		}(idx, resolver)
	}
	wg.Wait()
	return results
}

func acquireResolverSlot(ctx context.Context, slots chan struct{}) bool {
	if ctx.Err() != nil {
		return false
	}
	select {
	case slots <- struct{}{}:
		if ctx.Err() != nil {
			releaseResolverSlot(slots)
			return false
		}
		return true
	case <-ctx.Done():
		return false
	}
}

func releaseResolverSlot(slots chan struct{}) {
	<-slots
}

func canceledQueryResult(resolver Resolver, protocol, domain string) QueryResult {
	return QueryResult{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		Protocol:        protocol,
		Domain:          domain,
		RecordsA:        []string{},
		RecordsAAAA:     []string{},
		CNAME:           []string{},
		ErrorType:       "network_error",
		ErrorMessage:    "request canceled before resolver slot was available",
		Alerts:          []string{AlertNetworkError},
		AlertCodes:      []string{AlertNetworkError},
	}
}

func canceledBenchmarkResult(resolver Resolver, domain string, queries int) BenchmarkResult {
	return BenchmarkResult{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		Domain:          domain,
		Queries:         queries,
		SamplesMs:       []float64{},
		RecordsA:        []string{},
		ErrorCount:      1,
		Alerts:          []string{AlertNetworkError},
		AlertCodes:      []string{AlertNetworkError},
	}
}

func canceledProtocolComparison(resolver Resolver, domain string) ProtocolComparison {
	return ProtocolComparison{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		DOTHostname:     resolver.DOTHostname,
		Domain:          domain,
		TLSStatus:       "inconclusive",
		ErrorType:       "network_error",
		ErrorMessage:    "request canceled before resolver slot was available",
		Alerts:          []string{AlertNetworkError},
		AlertCodes:      []string{AlertNetworkError},
	}
}

func benchmarkResolver(ctx context.Context, resolver Resolver, domain, recordType string, queries int, timeout time.Duration) BenchmarkResult {
	out := BenchmarkResult{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		Domain:          domain,
		Queries:         queries,
		SamplesMs:       []float64{},
		RecordsA:        []string{},
		Alerts:          []string{},
		AlertCodes:      []string{},
	}
	for i := 0; i < queries; i++ {
		result := queryOnce(ctx, resolver, ProtocolUDP, domain, recordType, timeout)
		if result.ErrorType == "timeout" {
			out.TimeoutCount++
			continue
		}
		if result.ErrorType != "" {
			out.ErrorCount++
			appendBenchmarkAlerts(&out, result.AlertCodes...)
			continue
		}
		out.SamplesMs = append(out.SamplesMs, result.LatencyMs)
		out.RCode = result.RCode
		if len(out.RecordsA) == 0 {
			out.RecordsA = result.RecordsA
		}
		appendBenchmarkAlerts(&out, result.AlertCodes...)
	}
	out.AverageLatencyMs = average(out.SamplesMs)
	out.MedianLatencyMs = median(out.SamplesMs)
	out.MinLatencyMs = min(out.SamplesMs)
	out.MaxLatencyMs = max(out.SamplesMs)
	if len(out.SamplesMs) == 0 && out.TimeoutCount > 0 {
		appendBenchmarkAlerts(&out, AlertRecurringTimeout)
	}
	return out
}

func compareResolver(ctx context.Context, resolver Resolver, domain, recordType string, queries int, timeout time.Duration) ProtocolComparison {
	out := ProtocolComparison{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		DOTHostname:     resolver.DOTHostname,
		Domain:          domain,
		TLSStatus:       "not_supported",
		Alerts:          []string{},
		AlertCodes:      []string{},
	}
	udp := sampleProtocol(ctx, resolver, ProtocolUDP, domain, recordType, queries, timeout)
	if len(udp.samples) > 0 {
		avg := average(udp.samples)
		out.UDPLatencyMs = &avg
	}
	out.UDPRCode = udp.rcode
	appendComparisonAlerts(&out, udp.alertCodes...)

	if !resolver.SupportsDOT {
		out.ErrorType = "unsupported"
		out.ErrorMessage = "resolver does not advertise DNS-over-TLS support in this module"
		appendComparisonAlerts(&out, AlertDOTUnsupported)
		return out
	}

	dot := sampleProtocol(ctx, resolver, ProtocolDOT, domain, recordType, queries, timeout)
	if len(dot.samples) > 0 {
		avg := average(dot.samples)
		out.DOTLatencyMs = &avg
		out.TLSStatus = "ok"
	} else if dot.tlsErrors > 0 {
		out.TLSStatus = "handshake_error"
		out.ErrorType = "tls_error"
		out.ErrorMessage = "DoT handshake failed or timed out"
	} else {
		out.TLSStatus = "inconclusive"
		out.ErrorType = "network_error"
		out.ErrorMessage = "DoT query did not return successful samples"
	}
	out.DOTRCode = dot.rcode
	appendComparisonAlerts(&out, dot.alertCodes...)

	if out.UDPLatencyMs != nil && out.DOTLatencyMs != nil {
		diff := *out.DOTLatencyMs - *out.UDPLatencyMs
		out.DifferenceMs = &diff
		if *out.UDPLatencyMs > 0 {
			overhead := diff / *out.UDPLatencyMs * 100
			out.OverheadPercent = &overhead
		}
	}
	if out.UDPRCode != "" && out.DOTRCode != "" && out.UDPRCode != out.DOTRCode {
		appendComparisonAlerts(&out, AlertRCODEUDPDoTDivergence)
	}
	return out
}

type protocolSample struct {
	samples    []float64
	rcode      string
	alertCodes []string
	tlsErrors  int
}

func sampleProtocol(ctx context.Context, resolver Resolver, protocol, domain, recordType string, queries int, timeout time.Duration) protocolSample {
	out := protocolSample{samples: []float64{}, alertCodes: []string{}}
	for i := 0; i < queries; i++ {
		result := queryOnce(ctx, resolver, protocol, domain, recordType, timeout)
		if result.ErrorType == "tls_error" {
			out.tlsErrors++
		}
		if result.ErrorType == "" {
			out.samples = append(out.samples, result.LatencyMs)
			if out.rcode == "" {
				out.rcode = result.RCode
			}
		}
		out.alertCodes = appendUnique(out.alertCodes, result.AlertCodes...)
	}
	return out
}

func summarizeQueryResults(results []QueryResult) Summary {
	summary := Summary{Total: len(results)}
	latencies := []float64{}
	fastestMs := 0.0
	slowestMs := 0.0
	for _, result := range results {
		if result.ErrorType == "timeout" {
			summary.Timeout++
		}
		if result.ErrorType == "no_response" || hasAlertCode(result.AlertCodes, AlertEmptyResponse) {
			summary.NoResponse++
		}
		if result.ErrorType != "" && result.ErrorType != "no_response" && result.ErrorType != "timeout" {
			summary.Errors++
		}
		if result.ErrorType == "" && result.RCode == "NOERROR" {
			summary.Success++
			latencies = append(latencies, result.LatencyMs)
			if summary.FastestResolver == "" || result.LatencyMs < fastestMs {
				summary.FastestResolver = result.ResolverName
				fastestMs = result.LatencyMs
			}
			if summary.SlowestResolver == "" || result.LatencyMs > slowestMs {
				summary.SlowestResolver = result.ResolverName
				slowestMs = result.LatencyMs
			}
		}
		if hasDivergence(result.AlertCodes) {
			summary.Divergent++
		}
	}
	fillLatencySummary(&summary, latencies)
	return summary
}

func summarizeBenchmarkResults(results []BenchmarkResult) Summary {
	summary := Summary{Total: len(results)}
	latencies := []float64{}
	for _, result := range results {
		if len(result.SamplesMs) > 0 {
			summary.Success++
			latencies = append(latencies, result.AverageLatencyMs)
			if summary.FastestResolver == "" {
				summary.FastestResolver = result.ResolverName
			}
			summary.SlowestResolver = result.ResolverName
		}
		summary.Timeout += result.TimeoutCount
		summary.Errors += result.ErrorCount
		if hasDivergence(result.AlertCodes) {
			summary.Divergent++
		}
	}
	fillLatencySummary(&summary, latencies)
	return summary
}

func summarizeComparisonResults(results []ProtocolComparison) Summary {
	summary := Summary{Total: len(results)}
	latencies := []float64{}
	for _, result := range results {
		if result.DOTLatencyMs != nil {
			summary.Success++
			latencies = append(latencies, *result.DOTLatencyMs)
			if summary.FastestResolver == "" {
				summary.FastestResolver = result.ResolverName
			}
			summary.SlowestResolver = result.ResolverName
		}
		if result.ErrorType == "timeout" {
			summary.Timeout++
		} else if result.ErrorType != "" {
			summary.Errors++
		}
		if hasDivergence(result.AlertCodes) {
			summary.Divergent++
		}
	}
	fillLatencySummary(&summary, latencies)
	return summary
}

func annotateDivergence(results []QueryResult, recordType string) {
	majority := majorityAnswer(results, recordType)
	if majority == "" {
		return
	}
	for idx := range results {
		if results[idx].ErrorType != "" || results[idx].RCode != "NOERROR" {
			continue
		}
		if answerKey(results[idx], recordType) != majority {
			addQueryAlert(&results[idx], AlertRecordDivergence)
		}
	}
}

func majorityAnswer(results []QueryResult, recordType string) string {
	counts := map[string]int{}
	for _, result := range results {
		if result.ErrorType != "" || result.RCode != "NOERROR" {
			continue
		}
		key := answerKey(result, recordType)
		if key == "" {
			continue
		}
		counts[key]++
	}
	var best string
	for key, count := range counts {
		if count > counts[best] {
			best = key
		}
	}
	return best
}

func answerKey(result QueryResult, recordType string) string {
	records := append([]string{}, result.RecordsA...)
	if strings.EqualFold(recordType, "AAAA") {
		records = append([]string{}, result.RecordsAAAA...)
	}
	sort.Strings(records)
	return strings.Join(records, ",")
}

func appendUnique(items []string, values ...string) []string {
	seen := map[string]bool{}
	for _, item := range items {
		seen[item] = true
	}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			continue
		}
		items = append(items, value)
		seen[value] = true
	}
	return items
}

func appendBenchmarkAlerts(result *BenchmarkResult, codes ...string) {
	result.AlertCodes = appendUnique(result.AlertCodes, codes...)
	result.Alerts = appendUnique(result.Alerts, codes...)
}

func appendComparisonAlerts(result *ProtocolComparison, codes ...string) {
	result.AlertCodes = appendUnique(result.AlertCodes, codes...)
	result.Alerts = appendUnique(result.Alerts, codes...)
}

func hasAlertCode(alertCodes []string, needle string) bool {
	for _, alertCode := range alertCodes {
		if alertCode == needle {
			return true
		}
	}
	return false
}

func hasDivergence(alertCodes []string) bool {
	for _, alertCode := range alertCodes {
		if alertCode == AlertRecordDivergence || alertCode == AlertRCODEUDPDoTDivergence {
			return true
		}
	}
	return false
}

func fillLatencySummary(summary *Summary, values []float64) {
	summary.AverageLatencyMs = average(values)
	summary.MedianLatencyMs = median(values)
}

func average(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	var total float64
	for _, value := range values {
		total += value
	}
	return total / float64(len(values))
}

func median(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sorted := append([]float64{}, values...)
	sort.Float64s(sorted)
	mid := len(sorted) / 2
	if len(sorted)%2 == 0 {
		return (sorted[mid-1] + sorted[mid]) / 2
	}
	return sorted[mid]
}

func min(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	out := values[0]
	for _, value := range values[1:] {
		if value < out {
			out = value
		}
	}
	return out
}

func max(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	out := values[0]
	for _, value := range values[1:] {
		if value > out {
			out = value
		}
	}
	return out
}
