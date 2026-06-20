// Package blackhorn adapts github.com/DonatoReis/blackhorn-modules to the
// orbit-core module contract.
package blackhorn

import (
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"sort"
	"strings"
	"sync"

	bhmodule "github.com/DonatoReis/blackhorn-modules/pkg/module"
	"github.com/DonatoReis/blackhorn-modules/pkg/registry"
	"github.com/orbit-security/orbit-core/internal/modules"
)

//go:generate go run ./cmd/generate

var contextMu sync.Mutex

type BlackhornModule struct {
	name string
	meta *registry.Meta
}

func New(name string) *BlackhornModule {
	return &BlackhornModule{name: name, meta: registry.Lookup(name)}
}

func (m *BlackhornModule) ID() string         { return "bh." + m.name }
func (m *BlackhornModule) BinaryName() string { return "" }

func (m *BlackhornModule) Name() string {
	if m.meta != nil && m.meta.Name != "" {
		return m.meta.Name
	}
	return m.name
}

func (m *BlackhornModule) Preconditions() []modules.ContextKey {
	if m.meta == nil {
		return nil
	}
	keys := contextKeysForTypes(m.meta.InputTypes, true)
	// InputTypes are alternatives, while the current policy models conjunctions.
	// A multi-context module consumes the direct target and optional URL list.
	if len(keys) > 1 {
		return nil
	}
	return keys
}

func (m *BlackhornModule) Produces() []modules.ContextKey {
	if m.meta == nil {
		return nil
	}
	return contextKeysForTypes(m.meta.OutputTypes, false)
}

func (m *BlackhornModule) Intensity() modules.Intensity {
	if m.meta == nil {
		return modules.IntensityStandard
	}
	switch m.meta.Category {
	case registry.CategoryOSINTBrasil, registry.CategoryOSINTEmail,
		registry.CategoryOSINTUsername, registry.CategoryThreatIntel,
		registry.CategorySecrets:
		return modules.IntensityPassive
	case registry.CategoryRecon, registry.CategoryCloud, registry.CategoryFingerprint,
		registry.CategoryUtil:
		return modules.IntensitySafeActive
	case registry.CategoryNetworkScan, registry.CategoryWireless:
		return modules.IntensityAggressive
	default:
		return modules.IntensityStandard
	}
}

func (m *BlackhornModule) BuildCommand(*modules.ScanContext) (*modules.Command, error) {
	return nil, nil
}

func (m *BlackhornModule) ParseLine(string) (*modules.Output, error) {
	return nil, nil
}

func (m *BlackhornModule) OnComplete(scanCtx *modules.ScanContext, outputs []modules.Output) []modules.Output {
	ctx := context.Background()
	if scanCtx != nil && scanCtx.Context != nil {
		ctx = scanCtx.Context
	}
	result, err := m.Complete(ctx, scanCtx, outputs)
	if err != nil {
		slog.Warn("blackhorn native module failed", "module", m.ID(), "error", err)
		return nil
	}
	return result
}

func (m *BlackhornModule) Complete(
	ctx context.Context,
	scanCtx *modules.ScanContext,
	_ []modules.Output,
) ([]modules.Output, error) {
	if m.meta == nil {
		return nil, fmt.Errorf("metadata not found for %s", m.name)
	}
	if !gatesSatisfied(m.meta, scanCtx) {
		return nil, nil
	}

	native, err := registry.New(m.name)
	if err != nil {
		return nil, err
	}
	input := bhmodule.Input{
		Target:  targetValue(scanCtx),
		URLs:    webEndpoints(scanCtx),
		Options: mergedOptions(m.meta, scanCtx),
	}
	findings, err := native.Run(ctx, input)
	if err != nil {
		return nil, err
	}

	out := make([]modules.Output, 0, len(findings)*2)
	for _, finding := range findings {
		out = append(out, findingOutput(m, finding, input.Target))
		if asset, ok := findingAssetOutput(finding); ok {
			out = append(out, asset)
			promoteContext(scanCtx, asset)
		}
	}
	return out, nil
}

func (m *BlackhornModule) ModuleDescription() string {
	if m.meta == nil {
		return ""
	}
	return m.meta.Description
}

func (m *BlackhornModule) ModuleInputTypes() []string {
	if m.meta == nil {
		return nil
	}
	return append([]string(nil), m.meta.InputTypes...)
}

func (m *BlackhornModule) ModuleOutputTypes() []string {
	if m.meta == nil {
		return nil
	}
	return append([]string(nil), m.meta.OutputTypes...)
}

func (m *BlackhornModule) ModuleGates() []string {
	if m.meta == nil {
		return nil
	}
	out := make([]string, 0, len(m.meta.Gates))
	for _, gate := range m.meta.Gates {
		out = append(out, string(gate))
	}
	return out
}

func (m *BlackhornModule) SupportsTargetType(targetType string) bool {
	if m.meta == nil {
		return false
	}
	accepted := make(map[string]struct{}, len(m.meta.InputTypes))
	for _, inputType := range m.meta.InputTypes {
		accepted[strings.ToLower(strings.TrimSpace(inputType))] = struct{}{}
	}
	switch targetType {
	case "domain", "subdomain", "organization":
		return acceptsAny(accepted, "domain", "hostname", "url", "endpoint", "ip")
	case "url":
		return acceptsAny(accepted, "url", "endpoint", "domain", "hostname", "ip")
	case "ip", "ip_range":
		return acceptsAny(accepted, "ip", "url", "endpoint")
	case "repository":
		return acceptsAny(accepted, "repository", "package", "apk")
	default:
		_, ok := accepted[targetType]
		return ok
	}
}

func gatesSatisfied(meta *registry.Meta, scanCtx *modules.ScanContext) bool {
	if len(meta.Gates) == 0 {
		return true
	}
	if scanCtx == nil || scanCtx.ModuleSecrets == nil {
		return false
	}
	secrets := scanCtx.ModuleSecrets["bh."+meta.Name]
	for _, gate := range meta.Gates {
		if !strings.EqualFold(strings.TrimSpace(secrets[string(gate)]), "true") {
			return false
		}
	}
	return true
}

func mergedOptions(meta *registry.Meta, scanCtx *modules.ScanContext) map[string]string {
	options := make(map[string]string, len(meta.Options))
	for _, option := range meta.Options {
		if option.Default != "" {
			options[option.Key] = option.Default
		}
	}
	if scanCtx == nil || scanCtx.ModuleOptions == nil {
		return options
	}
	for key, value := range scanCtx.ModuleOptions["bh."+meta.Name] {
		if value != nil {
			options[key] = fmt.Sprint(value)
		}
	}
	secrets := scanCtx.ModuleSecrets["bh."+meta.Name]
	for _, gate := range meta.Gates {
		key := string(gate)
		if strings.EqualFold(strings.TrimSpace(secrets[key]), "true") {
			options[key] = "true"
		}
	}
	return options
}

func targetValue(scanCtx *modules.ScanContext) string {
	if scanCtx == nil {
		return ""
	}
	if strings.TrimSpace(scanCtx.RootDomain) != "" {
		return scanCtx.RootDomain
	}
	return scanCtx.TargetValue
}

func webEndpoints(scanCtx *modules.ScanContext) []string {
	if scanCtx == nil {
		return nil
	}
	return append([]string(nil), scanCtx.WebEndpoints...)
}

func findingOutput(mod *BlackhornModule, finding bhmodule.Finding, fallbackHost string) modules.Output {
	host := strings.TrimSpace(finding.URL)
	if host == "" {
		host = fallbackHost
	}
	return modules.Output{
		Type:       modules.OutputFinding,
		Properties: stringMapToAny(finding.Extra),
		Finding: &modules.RawFinding{
			Title:       humanizeType(finding.Type),
			Description: finding.Detail,
			Severity:    severityString(finding.Severity),
			Host:        host,
			TemplateID:  mod.ID() + ":" + finding.Type,
			Confidence:  "medium",
			Tags:        []string{"native", "blackhorn-modules", finding.Type},
			Matched:     finding.URL,
		},
	}
}

func findingAssetOutput(finding bhmodule.Finding) (modules.Output, bool) {
	if strings.EqualFold(strings.TrimSpace(finding.Extra["promote_to_context"]), "false") {
		return modules.Output{}, false
	}
	kind := strings.ToLower(finding.Type)
	switch {
	case containsAny(kind, "subdomain", "host", "domain"):
		value := firstFindingValue(finding, "subdomain", "host", "domain", "value")
		if normalized := normalizeHost(value); normalized != "" && net.ParseIP(normalized) == nil {
			return modules.Output{Type: modules.OutputAsset, AssetType: "subdomain", Value: normalized, Properties: stringMapToAny(finding.Extra)}, true
		}
	case containsAny(kind, "ip", "port", "service"):
		value := firstFindingValue(finding, "ip", "host", "address", "value")
		if normalized := normalizeIP(value); normalized != "" {
			return modules.Output{Type: modules.OutputAsset, AssetType: "ip", Value: normalized, Properties: stringMapToAny(finding.Extra)}, true
		}
	case containsAny(kind, "url", "endpoint", "path"):
		value := firstFindingValue(finding, "url", "endpoint", "path", "value")
		if normalized := normalizeURL(value); normalized != "" {
			return modules.Output{Type: modules.OutputURL, AssetType: "url", Value: normalized, Properties: stringMapToAny(finding.Extra)}, true
		}
	}
	return modules.Output{}, false
}

func promoteContext(scanCtx *modules.ScanContext, output modules.Output) {
	if scanCtx == nil || output.Value == "" {
		return
	}
	contextMu.Lock()
	defer contextMu.Unlock()
	ensureSeenSets(scanCtx)
	switch output.AssetType {
	case "subdomain":
		root := strings.ToLower(strings.TrimSpace(scanCtx.RootDomain))
		if root != "" && output.Value != root && !strings.HasSuffix(output.Value, "."+root) {
			return
		}
		if _, ok := scanCtx.SeenSubdomains[output.Value]; !ok {
			scanCtx.SeenSubdomains[output.Value] = struct{}{}
			scanCtx.Subdomains = append(scanCtx.Subdomains, output.Value)
		}
	case "ip":
		if _, ok := scanCtx.SeenIPs[output.Value]; !ok {
			scanCtx.SeenIPs[output.Value] = struct{}{}
			scanCtx.IPs = append(scanCtx.IPs, output.Value)
		}
	case "url":
		if _, ok := scanCtx.SeenEndpoints[output.Value]; !ok {
			scanCtx.SeenEndpoints[output.Value] = struct{}{}
			scanCtx.WebEndpoints = append(scanCtx.WebEndpoints, output.Value)
		}
	}
}

func ensureSeenSets(scanCtx *modules.ScanContext) {
	if scanCtx.SeenSubdomains == nil {
		scanCtx.SeenSubdomains = make(map[string]struct{})
	}
	if scanCtx.SeenIPs == nil {
		scanCtx.SeenIPs = make(map[string]struct{})
	}
	if scanCtx.SeenEndpoints == nil {
		scanCtx.SeenEndpoints = make(map[string]struct{})
	}
}

func contextKeysForTypes(values []string, input bool) []modules.ContextKey {
	seen := make(map[modules.ContextKey]struct{})
	for _, value := range values {
		value = strings.ToLower(value)
		var key modules.ContextKey
		switch {
		case containsAny(value, "subdomain", "hostname", "domain"):
			if input {
				key = modules.KeyRootDomain
			} else {
				key = modules.KeySubdomains
			}
		case containsAny(value, "ip", "port", "service"):
			key = modules.KeyIPs
		case containsAny(value, "url", "endpoint", "path"):
			key = modules.KeyWebEndpoints
		case containsAny(value, "vuln", "finding", "misconfiguration", "exposed"):
			key = modules.KeyFindings
		default:
			continue
		}
		seen[key] = struct{}{}
	}
	out := make([]modules.ContextKey, 0, len(seen))
	for key := range seen {
		out = append(out, key)
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

func firstFindingValue(finding bhmodule.Finding, keys ...string) string {
	for _, key := range keys {
		if value := strings.TrimSpace(finding.Extra[key]); value != "" {
			return value
		}
	}
	return finding.URL
}

func normalizeHost(value string) string {
	value = strings.TrimSpace(strings.ToLower(value))
	if parsed, err := url.Parse(value); err == nil && parsed.Hostname() != "" {
		return parsed.Hostname()
	}
	host, _, err := net.SplitHostPort(value)
	if err == nil {
		return strings.Trim(host, "[]")
	}
	return strings.TrimSuffix(strings.Trim(value, "[]"), ".")
}

func normalizeIP(value string) string {
	host := normalizeHost(value)
	if ip := net.ParseIP(host); ip != nil {
		return ip.String()
	}
	return ""
}

func normalizeURL(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}
	return parsed.String()
}

func severityString(severity bhmodule.Severity) string {
	switch severity {
	case bhmodule.SeverityInfo:
		return "info"
	case bhmodule.SeverityLow:
		return "low"
	case bhmodule.SeverityMedium:
		return "medium"
	case bhmodule.SeverityHigh:
		return "high"
	case bhmodule.SeverityCritical:
		return "critical"
	default:
		return "info"
	}
}

func humanizeType(value string) string {
	value = strings.TrimSpace(strings.ReplaceAll(value, "_", " "))
	if value == "" {
		return "Native module finding"
	}
	return strings.ToUpper(value[:1]) + value[1:]
}

func stringMapToAny(values map[string]string) map[string]any {
	if len(values) == 0 {
		return nil
	}
	out := make(map[string]any, len(values))
	for key, value := range values {
		out[key] = value
	}
	return out
}

func acceptsAny(values map[string]struct{}, candidates ...string) bool {
	for _, candidate := range candidates {
		if _, ok := values[candidate]; ok {
			return true
		}
	}
	return false
}

func containsAny(value string, candidates ...string) bool {
	for _, candidate := range candidates {
		if strings.Contains(value, candidate) {
			return true
		}
	}
	return false
}
