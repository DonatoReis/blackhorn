package modules

import (
	"context"
	"sort"
	"strconv"
	"time"
)

// Intensity define o nível de agressividade de um módulo.
type Intensity int

const (
	IntensityPassive    Intensity = 1
	IntensitySafeActive Intensity = 2
	IntensityStandard   Intensity = 3
	IntensityAggressive Intensity = 4
)

// ContextKey é o que um módulo consome ou produz no ScanContext.
type ContextKey string

const (
	KeyRootDomain   ContextKey = "root_domain"
	KeySubdomains   ContextKey = "subdomains"
	KeyIPs          ContextKey = "ips"
	KeyPorts        ContextKey = "ports"
	KeyWebEndpoints ContextKey = "web_endpoints"
	KeyTechnologies ContextKey = "technologies"
	KeyFindings     ContextKey = "findings"
	KeySecrets      ContextKey = "secrets"
	KeyURLs         ContextKey = "urls"
	KeyCertificates ContextKey = "certificates"
)

// OutputType é o tipo de saída que um módulo emite.
type OutputType string

const (
	OutputAsset   OutputType = "asset"
	OutputFinding OutputType = "finding"
	OutputTech    OutputType = "technology"
	OutputURL     OutputType = "url"
	OutputSecret  OutputType = "secret"
)

// Output é uma linha de saída normalizada de um módulo.
type Output struct {
	Type       OutputType
	AssetType  string
	Value      string
	Properties map[string]any
	Finding    *RawFinding
}

// RawFinding é um finding não-processado vindo de um módulo.
type RawFinding struct {
	Title       string
	Description string
	Severity    string
	Host        string
	TemplateID  string
	CveIDs      []string
	CweIDs      []string
	Confidence  string
	Remediation string
	References  []string
	Tags        []string
	Request     string
	Response    string
	Matched     string
}

// Command é o processo externo que o módulo precisa executar.
type Command struct {
	Binary         string
	Args           []string
	Timeout        time.Duration
	Env            []string
	RateLimitKey   string
	WorkDir        string
	AllowExitCodes []int
	ForceStdinEOF  bool
	CleanupPaths   []string
}

const StdinFilePlaceholder = "{{ORBIT_STDIN_FILE}}"

// ScanContext contém o estado acumulado do scan.
type ScanContext struct {
	Context         context.Context
	ScanID          string
	TargetType      string
	TargetValue     string
	RootDomain      string
	RawInput        string
	Profile         string
	DataDir         string
	GlobalRateLimit int
	ModuleOptions   map[string]map[string]any
	ModuleSecrets   map[string]map[string]string
	Subdomains      []string
	IPs             []string
	WebEndpoints    []string
	Technologies    []string
	ScopePolicy     ScopePolicy
	RawOutput       string // buffer temporário do runner para OnComplete

	// WildcardDNS é true quando *.RootDomain resolve para qualquer coisa.
	// Módulos de permutação devem ser mais conservadores neste caso.
	WildcardDNS bool

	// conjuntos para dedup O(1) durante execução do stage (populado por executor)
	SeenSubdomains map[string]struct{}
	SeenIPs        map[string]struct{}
	SeenEndpoints  map[string]struct{}
}

func scanContext(ctx *ScanContext) context.Context {
	if ctx != nil && ctx.Context != nil {
		return ctx.Context
	}
	return context.Background()
}

func rateLimitArg(ctx *ScanContext, fallback int) string {
	return strconv.Itoa(rateLimitValue(ctx, fallback))
}

func rateLimitValue(ctx *ScanContext, fallback int) int {
	if ctx != nil && ctx.GlobalRateLimit > 0 {
		return ctx.GlobalRateLimit
	}
	return fallback
}

// ScopePolicy define o que está in/out of scope.
type ScopePolicy struct {
	AllowedDomains []string
	BlockedCIDRs   []string
	MaxIntensity   Intensity
}

func (sp ScopePolicy) IsInScope(host string) bool {
	if len(sp.AllowedDomains) == 0 {
		return true // sem restrição = tudo in scope
	}
	for _, d := range sp.AllowedDomains {
		if host == d || hasSuffix(host, "."+d) {
			return true
		}
	}
	return false
}

func hasSuffix(s, suffix string) bool {
	return len(s) >= len(suffix) && s[len(s)-len(suffix):] == suffix
}

// Module é o contrato que cada wrapper de ferramenta deve implementar.
type Module interface {
	ID() string
	Name() string
	BinaryName() string // "" = módulo passivo (apenas HTTP)
	Preconditions() []ContextKey
	Produces() []ContextKey
	Intensity() Intensity
	BuildCommand(ctx *ScanContext) (*Command, error)
	ParseLine(line string) (*Output, error)
	OnComplete(ctx *ScanContext, outputs []Output) []Output
}

// ContextualCompleter permite que módulos nativos preservem cancelamento e
// deadline sem alterar o contrato histórico de OnComplete.
type ContextualCompleter interface {
	Complete(context.Context, *ScanContext, []Output) ([]Output, error)
}

// ModuleMetadata expõe metadados opcionais usados pelo planner e pela UI.
type ModuleMetadata interface {
	ModuleDescription() string
	ModuleInputTypes() []string
	ModuleOutputTypes() []string
	ModuleGates() []string
	SupportsTargetType(string) bool
}

// Registry mantém todos os módulos registrados.
type Registry struct {
	modules map[string]Module
}

func NewRegistry() *Registry {
	r := &Registry{modules: make(map[string]Module)}
	// Registra todos os módulos disponíveis
	for _, m := range allModules() {
		r.modules[m.ID()] = m
	}
	return r
}

func (r *Registry) Get(id string) (Module, bool) {
	m, ok := r.modules[id]
	return m, ok
}

func (r *Registry) Register(m Module) {
	if r.modules == nil {
		r.modules = make(map[string]Module)
	}
	r.modules[m.ID()] = m
}

func (r *Registry) All() []Module {
	ms := make([]Module, 0, len(r.modules))
	for _, m := range r.modules {
		ms = append(ms, m)
	}
	return ms
}

func allModules() []Module {
	return []Module{
		// ── Recon passivo ──────────────────────────────────────────
		&SimpleReconModule{},
		&SubfinderModule{},
		&WhoisModule{},
		&DigModule{},
		&OpensslModule{},
		&WaybackURLsModule{},
		&ParamSpiderModule{},
		// ── Secret scanning passivo ────────────────────────────────
		&TrufflehogModule{},
		&GitleaksModule{},
		// ── DNS / Port / Web probing + URL history ─────────────────
		&DnsxModule{},
		&HttpxModule{},
		&NaabuModule{},
		// ── Takeover detection (pós-DNS) ───────────────────────────
		&TakeoverModule{},
		// ── URL validation (filtro anti-soft-404 pós-wayback/katana) ──
		&HttpxValidateModule{},
		// ── Fingerprinting + URL processing ───────────────────────
		&WhatwebModule{},
		&UroModule{},
		&UnfurlModule{},
		&TestsslModule{},
		&CorsyModule{},
		&ArjunModule{},
		// ── Sensitive files + API docs ─────────────────────────────
		&SensitiveModule{},
		// ── Web crawling ───────────────────────────────────────────
		&KatanaModule{},
		// ── Vuln scanning ──────────────────────────────────────────
		&NucleiModule{},
		&KxssModule{},
		&DalfoxModule{},
		&WpscanModule{},
		// ── Passive HTTP vuln detection ────────────────────────────
		&SSTIModule{},
		&OpenRedirectModule{},
		&VerbTamperModule{},
		&GraphQLModule{},
		&JWTAuditModule{},
	}
}

// ModulesForTarget retorna os módulos relevantes para um tipo de target e perfil.
func ModulesForTarget(reg *Registry, targetType, profile string) []Module {
	intensityMap := map[string]Intensity{
		"passive":     IntensityPassive,
		"stealth":     IntensityPassive,
		"fast":        IntensitySafeActive,
		"safe_active": IntensitySafeActive,
		"standard":    IntensityStandard,
		"deep":        IntensityAggressive,
		"aggressive":  IntensityAggressive,
	}
	maxIntensity := intensityMap[profile]
	if maxIntensity == 0 {
		maxIntensity = IntensityStandard
	}

	relevantIDs := relevantModuleIDs(targetType)
	var result []Module
	seen := make(map[string]struct{}, len(relevantIDs))
	for _, id := range relevantIDs {
		m, ok := reg.Get(id)
		if !ok {
			continue
		}
		if m.Intensity() <= maxIntensity {
			result = append(result, m)
			seen[id] = struct{}{}
		}
	}

	nativeModules := make([]Module, 0)
	for _, m := range reg.All() {
		if _, ok := seen[m.ID()]; ok {
			continue
		}
		meta, ok := m.(ModuleMetadata)
		if !ok || !meta.SupportsTargetType(targetType) || m.Intensity() > maxIntensity {
			continue
		}
		nativeModules = append(nativeModules, m)
	}
	sort.Slice(nativeModules, func(i, j int) bool {
		return nativeModules[i].ID() < nativeModules[j].ID()
	})
	result = append(result, nativeModules...)
	return result
}

func relevantModuleIDs(targetType string) []string {
	switch targetType {
	case "domain", "subdomain":
		// Stage 1 (passive, parallel): recon sem requisições ativas
		// Stage 2 (safe_active): DNS, port, HTTP probing
		// Stage 3 (standard): vuln scanning
		return []string{
			"recon.simplerecon",
			"recon.subfinder",
			"recon.whois",
			"recon.dig",
			"recon.openssl",
			"recon.dnsx",
			"recon.takeover",
			"scan.naabu",
			"web.httpx",
			"web.whatweb",
			"web.waybackurls",
			"web.paramspider",
			"web.uro",
			"web.unfurl",
			"web.sensitive",
			"web.graphql",
			"web.katana",
			"web.httpx_validate",
			"web.nuclei",
			"web.testssl",
			"web.corsy",
			"web.arjun",
			"web.kxss",
			"web.dalfox",
			"web.wpscan",
			"web.ssti",
			"web.openredirect",
			"web.verbtamper",
			"web.jwtaudit",
		}
	case "ip":
		return []string{
			"recon.dig",
			"recon.whois",
			"scan.naabu",
			"web.httpx",
			"web.whatweb",
			"web.sensitive",
			"web.graphql",
			"web.nuclei",
			"web.testssl",
			"web.ssti",
			"web.openredirect",
			"web.verbtamper",
			"web.jwtaudit",
		}
	case "url":
		return []string{
			"recon.dig",     // DNS do host da URL (MX, NS, TXT — relevantes para takeover)
			"recon.openssl", // cert TLS do host
			"web.httpx",
			"web.whatweb",
			"web.waybackurls",
			"web.paramspider",
			"web.uro",
			"web.unfurl",
			"web.sensitive",
			"web.graphql",
			"web.katana",
			"web.httpx_validate",
			"web.nuclei",
			"web.testssl",
			"web.corsy",
			"web.arjun",
			"web.kxss",
			"web.dalfox",
			"web.wpscan",
			"web.ssti",
			"web.openredirect",
			"web.verbtamper",
			"web.jwtaudit",
		}
	case "repository":
		return []string{
			"secret.trufflehog",
			"secret.gitleaks",
		}
	case "organization":
		return []string{
			"recon.simplerecon",
			"recon.subfinder",
			"recon.whois",
			"recon.dig",
			"recon.dnsx",
			"recon.takeover",
			"scan.naabu",
			"web.httpx",
			"web.whatweb",
			"web.waybackurls",
			"web.paramspider",
			"web.uro",
			"web.unfurl",
			"web.sensitive",
			"web.graphql",
			"web.katana",
			"web.httpx_validate",
			"web.nuclei",
			"web.testssl",
			"web.corsy",
			"web.arjun",
			"web.kxss",
			"web.dalfox",
			"web.wpscan",
			"web.ssti",
			"web.openredirect",
			"web.verbtamper",
			"web.jwtaudit",
			"secret.trufflehog",
		}
	default:
		return []string{
			"recon.simplerecon",
			"recon.subfinder",
			"recon.whois",
			"recon.dig",
			"web.waybackurls",
			"recon.dnsx",
			"web.httpx",
			"web.nuclei",
		}
	}
}
