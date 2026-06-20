package planner

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/modules/blackhorn"
	"github.com/orbit-security/orbit-core/internal/privacy"
)

const (
	plannerVersion = "dag-planner.v1"
	policyVersion  = "module-policy.v1"
)

// ModuleNode representa um nó no DAG de execução.
type ModuleNode struct {
	ModuleID      string   `json:"module_id"`
	Name          string   `json:"name"`
	Category      string   `json:"category"`
	Intensity     string   `json:"intensity"`
	DependsOn     []string `json:"depends_on"`
	Preconditions []string `json:"preconditions,omitempty"`
	Produces      []string `json:"produces,omitempty"`
	Description   string   `json:"description,omitempty"`
	InputTypes    []string `json:"input_types,omitempty"`
	OutputTypes   []string `json:"output_types,omitempty"`
	Gates         []string `json:"gates,omitempty"`
}

// PlanTrace registra metadados seguros para reproduzir e auditar a decisão do planner.
type PlanTrace struct {
	PlannerVersion string `json:"planner_version"`
	PolicyVersion  string `json:"policy_version"`
	PlanHash       string `json:"plan_hash"`
	TargetHash     string `json:"target_hash"`
	CacheKey       string `json:"cache_key"`
	CacheHit       bool   `json:"cache_hit"`
	CacheAgeMs     int64  `json:"cache_age_ms"`
	BuiltAt        string `json:"built_at"`
	UpdatedAt      string `json:"updated_at"`
	ProcessingMode string `json:"processing_mode"`
	DecisionReason string `json:"decision_reason"`
	Confidence     int    `json:"confidence"`
	AvoidedModules int    `json:"avoided_modules"`
	FallbackUsed   bool   `json:"fallback_used"`
}

// Plan é o plano de execução completo.
type Plan struct {
	ScanID                string       `json:"scan_id"`
	TargetType            string       `json:"target_type"`
	TargetValue           string       `json:"target_value"`
	Profile               string       `json:"profile"`
	Modules               []ModuleNode `json:"modules"`
	Stages                [][]string   `json:"stages"`
	ModulesBlocked        []string     `json:"modules_blocked"`
	EstimatedDurationMins int          `json:"estimated_duration_mins"`
	RequiresApproval      bool         `json:"requires_approval"`
	Trace                 PlanTrace    `json:"trace"`
}

// stageAssignment mapeia module_id → stage index (0-based).
//
// Stage 0 — passive recon: sem I/O ativo, produz subdomains (subfinder, simplerecon, openssl)
// Stage 1 — active probing + URL history: DNS + port + HTTP probing + waybackurls/paramspider.
// Stage 2 — fingerprinting + URL enrichment: whatweb, uro/unfurl, arjun, testssl/corsy.
// Stage 3 — crawling: katana descobre novos URLs a partir dos endpoints confirmados
// Stage 4 — deep vuln scanning: dalfox/kxss/nuclei/wpscan
var stageAssignment = map[string]int{
	// Stage 0 — passive recon
	"recon.simplerecon": 0,
	"recon.subfinder":   0,
	"recon.whois":       0,
	"recon.dig":         0,
	"recon.openssl":     0,
	"secret.trufflehog": 0,
	"secret.gitleaks":   0,
	// Stage 1 — active probing + URL history (exibido como Stage 2 na UI)
	"recon.dnsx":      1,
	"scan.naabu":      1,
	"web.httpx":       1,
	"web.waybackurls": 1,
	"web.paramspider": 1,
	// Stage 1.5 — takeover detection (logo após dnsx resolver CNAMEs)
	"recon.takeover": 1,
	// Stage 2 — fingerprinting + URL enrichment + sensitive probing
	"web.whatweb":   2,
	"web.uro":       2,
	"web.unfurl":    2,
	"web.testssl":   2,
	"web.corsy":     2,
	"web.arjun":     2,
	"web.sensitive": 2, // probe paralela de ~60 paths sensíveis
	"web.graphql":   2, // probe de endpoints GraphQL
	// Stage 3 — crawling
	"web.katana": 3,
	// Stage 3.5 — validação pós-crawl: descarta URLs fantasma antes dos módulos de ataque.
	// Segundo passe de httpx leve que filtra soft 404s de waybackurls e katana.
	"web.httpx_validate": 3,
	// Stage 4 — deep vuln scanning
	"web.nuclei":       4,
	"web.kxss":         4,
	"web.dalfox":       4,
	"web.wpscan":       4,
	"web.ssti":         4, // testa parâmetros descobertos pelo katana/arjun
	"web.openredirect": 4,
	"web.verbtamper":   4,
	"web.jwtaudit":     4, // analisa JWTs encontrados nos outputs anteriores
}

// stageCategory é o label exibido no frontend por stage.
var stageCategory = map[string]string{
	"recon.simplerecon":  "SUBDOMAIN DISCOVERY",
	"recon.subfinder":    "SUBDOMAIN DISCOVERY",
	"recon.whois":        "WHOIS LOOKUP",
	"recon.dig":          "DNS RESOLUTION",
	"recon.openssl":      "CERT RECON",
	"web.waybackurls":    "URL DISCOVERY",
	"web.paramspider":    "PARAM DISCOVERY",
	"secret.trufflehog":  "SECRET DETECTION",
	"secret.gitleaks":    "SECRET DETECTION",
	"recon.dnsx":         "DNS PROBING",
	"scan.naabu":         "PORT SCANNING",
	"web.httpx":          "WEB PROBING",
	"recon.takeover":     "TAKEOVER DETECTION",
	"web.whatweb":        "FINGERPRINTING",
	"web.uro":            "URL FILTERING",
	"web.unfurl":         "URL PARSING",
	"web.testssl":        "TLS AUDIT",
	"web.corsy":          "CORS SCAN",
	"web.arjun":          "PARAM DISCOVERY",
	"web.sensitive":      "SENSITIVE FILES",
	"web.graphql":        "GRAPHQL PROBE",
	"web.katana":         "WEB CRAWLING",
	"web.httpx_validate": "URL VALIDATION",
	"web.nuclei":         "VULN DETECTION",
	"web.kxss":           "XSS DETECTION",
	"web.dalfox":         "XSS SCANNING",
	"web.wpscan":         "CMS SCAN",
	"web.ssti":           "SSTI DETECTION",
	"web.openredirect":   "OPEN REDIRECT",
	"web.verbtamper":     "VERB TAMPERING",
	"web.jwtaudit":       "JWT AUDIT",
}

var intensityLabel = map[modules.Intensity]string{
	modules.IntensityPassive:    "PASSIVE",
	modules.IntensitySafeActive: "SAFE",
	modules.IntensityStandard:   "STANDARD",
	modules.IntensityAggressive: "AGGRESSIVE",
}

// Build constrói o plano de execução para um target.
func Build(scanID, targetType, targetValue, profile string, reg *modules.Registry) *Plan {
	mods := modules.ModulesForTarget(reg, targetType, profile)

	// Agrupa módulos por stage usando a tabela explícita
	stageGroups := make(map[int][]string)
	moduleSet := make(map[string]bool)
	for _, m := range mods {
		moduleSet[m.ID()] = true
	}

	nodes := make([]ModuleNode, 0, len(mods))
	for _, m := range mods {
		stage := stageAssignment[m.ID()] // default 0 se não mapeado
		stageGroups[stage] = append(stageGroups[stage], m.ID())

		preconds := m.Preconditions()
		precondLabels := make([]string, 0, len(preconds))
		for _, p := range preconds {
			precondLabels = append(precondLabels, string(p))
		}
		produces := m.Produces()
		produceLabels := make([]string, 0, len(produces))
		for _, p := range produces {
			produceLabels = append(produceLabels, string(p))
		}
		var description string
		var inputTypes, outputTypes, gates []string
		if meta, ok := m.(modules.ModuleMetadata); ok {
			description = meta.ModuleDescription()
			inputTypes = meta.ModuleInputTypes()
			outputTypes = meta.ModuleOutputTypes()
			gates = meta.ModuleGates()
		}
		nodes = append(nodes, ModuleNode{
			ModuleID:      m.ID(),
			Name:          m.Name(),
			Category:      stageCategory[m.ID()],
			Intensity:     intensityLabel[m.Intensity()],
			DependsOn:     semanticDependencies(m, moduleSet, reg),
			Preconditions: precondLabels,
			Produces:      produceLabels,
			Description:   description,
			InputTypes:    inputTypes,
			OutputTypes:   outputTypes,
			Gates:         gates,
		})
	}

	// Monta stages na ordem correta (0, 1, 2, 3...)
	maxStage := 0
	for s := range stageGroups {
		if s > maxStage {
			maxStage = s
		}
	}
	stages := make([][]string, 0, maxStage+1)
	for i := 0; i <= maxStage; i++ {
		if group, ok := stageGroups[i]; ok && len(group) > 0 {
			stages = append(stages, group)
		}
	}

	plan := &Plan{
		ScanID:                scanID,
		TargetType:            targetType,
		TargetValue:           targetValue,
		Profile:               profile,
		Modules:               nodes,
		Stages:                stages,
		ModulesBlocked:        blockedModules(profile),
		EstimatedDurationMins: estimateDuration(mods, stages),
		RequiresApproval:      profile == "aggressive" || profile == "deep",
	}
	plan.refreshTrace("structural DAG built from target type, scan profile, module preconditions and declared outputs", true)
	return plan
}

func semanticDependencies(mod modules.Module, moduleSet map[string]bool, reg *modules.Registry) []string {
	deps := make([]string, 0)
	seen := make(map[string]bool)
	for id := range moduleSet {
		if id == mod.ID() {
			continue
		}
		producer, ok := reg.Get(id)
		if !ok {
			continue
		}
		if producesAny(producer, mod.Preconditions()) && !seen[id] {
			deps = append(deps, id)
			seen[id] = true
		}
	}
	sort.Strings(deps)
	return deps
}

func producesAny(mod modules.Module, keys []modules.ContextKey) bool {
	for _, produced := range mod.Produces() {
		for _, key := range keys {
			if produced == key {
				return true
			}
		}
	}
	return false
}

// ToJSON serializa o plano para armazenamento.
func (p *Plan) ToJSON() string {
	if p != nil {
		p.ensureTrace()
	}
	b, _ := json.Marshal(p)
	return string(b)
}

// FromJSON desserializa um plano.
func FromJSON(s string) (*Plan, error) {
	var p Plan
	if err := json.Unmarshal([]byte(s), &p); err != nil {
		return nil, fmt.Errorf("parse plan: %w", err)
	}
	p.ensureTrace()
	return &p, nil
}

// ApplyStageOrder substitui a ordem de execução por uma versão validada enviada
// pela UI. O override precisa conter exatamente os mesmos módulos do plano base.
func ApplyStageOrder(p *Plan, stages [][]string) error {
	if p == nil {
		return fmt.Errorf("plan is nil")
	}
	if len(stages) == 0 {
		return fmt.Errorf("module_stages cannot be empty")
	}

	expected := make(map[string]bool, len(p.Modules))
	for _, mod := range p.Modules {
		if mod.ModuleID != "" {
			expected[mod.ModuleID] = true
		}
	}
	if len(expected) == 0 {
		return fmt.Errorf("plan has no modules")
	}

	seen := make(map[string]bool, len(expected))
	cleaned := make([][]string, 0, len(stages))
	for stageIdx, stage := range stages {
		cleanStage := make([]string, 0, len(stage))
		for _, id := range stage {
			if id == "" {
				return fmt.Errorf("module_stages[%d] contains empty module id", stageIdx)
			}
			if !expected[id] {
				return fmt.Errorf("module_stages contains unknown module %q", id)
			}
			if seen[id] {
				return fmt.Errorf("module_stages contains duplicate module %q", id)
			}
			seen[id] = true
			cleanStage = append(cleanStage, id)
		}
		if len(cleanStage) > 0 {
			cleaned = append(cleaned, cleanStage)
		}
	}
	for id := range expected {
		if !seen[id] {
			return fmt.Errorf("module_stages missing module %q", id)
		}
	}
	if len(cleaned) == 0 {
		return fmt.Errorf("module_stages cannot contain only empty stages")
	}

	p.Stages = cleaned
	p.EstimatedDurationMins = estimateDuration(planModules(p), p.Stages)
	p.refreshTrace("operator stage override applied; module set preserved and duration recalculated", false)
	return nil
}

func (p *Plan) ensureTrace() {
	if p == nil {
		return
	}
	builtAt := p.Trace.BuiltAt
	updatedAt := p.Trace.UpdatedAt
	p.refreshTrace(p.Trace.DecisionReason, false)
	if builtAt != "" {
		p.Trace.BuiltAt = builtAt
	}
	if updatedAt != "" {
		p.Trace.UpdatedAt = updatedAt
	}
}

func (p *Plan) refreshTrace(reason string, resetTimestamp bool) {
	if p == nil {
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if resetTimestamp || p.Trace.BuiltAt == "" {
		p.Trace.BuiltAt = now
	}
	p.Trace.UpdatedAt = now
	p.Trace.PlannerVersion = plannerVersion
	p.Trace.PolicyVersion = policyVersion
	p.Trace.TargetHash = privacy.Fingerprint("target", p.TargetValue)
	p.Trace.CacheKey = CacheKey(p.TargetType, p.TargetValue, p.Profile)
	p.Trace.ProcessingMode = "structural_dag"
	if reason == "" {
		reason = "legacy plan metadata backfilled from persisted DAG"
	}
	p.Trace.DecisionReason = reason
	p.Trace.Confidence = planConfidence(p)
	p.Trace.AvoidedModules = len(p.ModulesBlocked)
	p.Trace.FallbackUsed = len(p.Modules) == 0 || len(p.Stages) == 0
	p.Trace.PlanHash = p.computeHash()
}

func (p *Plan) computeHash() string {
	if p == nil {
		return ""
	}
	payload := struct {
		PlannerVersion        string       `json:"planner_version"`
		PolicyVersion         string       `json:"policy_version"`
		TargetType            string       `json:"target_type"`
		TargetHash            string       `json:"target_hash"`
		Profile               string       `json:"profile"`
		Modules               []ModuleNode `json:"modules"`
		Stages                [][]string   `json:"stages"`
		ModulesBlocked        []string     `json:"modules_blocked"`
		EstimatedDurationMins int          `json:"estimated_duration_mins"`
		RequiresApproval      bool         `json:"requires_approval"`
	}{
		PlannerVersion:        plannerVersion,
		PolicyVersion:         policyVersion,
		TargetType:            p.TargetType,
		TargetHash:            privacy.Fingerprint("target", p.TargetValue),
		Profile:               p.Profile,
		Modules:               p.Modules,
		Stages:                p.Stages,
		ModulesBlocked:        append([]string(nil), p.ModulesBlocked...),
		EstimatedDurationMins: p.EstimatedDurationMins,
		RequiresApproval:      p.RequiresApproval,
	}
	sort.Strings(payload.ModulesBlocked)
	b, _ := json.Marshal(payload)
	sum := sha256.Sum256(b)
	return fmt.Sprintf("%x", sum[:])
}

func planConfidence(p *Plan) int {
	if p == nil {
		return 0
	}
	score := 55
	if p.TargetValue != "" {
		score += 12
	}
	if p.TargetType != "" {
		score += 8
	}
	if len(p.Modules) > 0 {
		score += 8
	}
	if len(p.Stages) > 0 {
		score += 7
	}
	if len(p.ModulesBlocked) > 0 {
		score += 4
	}
	if p.RequiresApproval {
		score -= 10
	}
	if len(p.Modules) == 0 || len(p.Stages) == 0 {
		score -= 25
	}
	if score < 20 {
		return 20
	}
	if score > 96 {
		return 96
	}
	return score
}

func planModules(p *Plan) []modules.Module {
	reg := blackhorn.NewRegistry()
	out := make([]modules.Module, 0, len(p.Modules))
	for _, node := range p.Modules {
		if mod, ok := reg.Get(node.ModuleID); ok {
			out = append(out, mod)
		}
	}
	return out
}

// estimateDuration soma o módulo mais lento de cada stage.
func estimateDuration(mods []modules.Module, stages [][]string) int {
	durMap := make(map[string]int, len(mods))
	for _, m := range mods {
		durMap[m.ID()] = moduleDurationMins(m.ID())
	}
	total := 0
	for _, stage := range stages {
		maxInStage := 0
		for _, id := range stage {
			if d := durMap[id]; d > maxInStage {
				maxInStage = d
			}
		}
		total += maxInStage
	}
	if total == 0 {
		return 15
	}
	return total + 3 // buffer
}

func moduleDurationMins(id string) int {
	durs := map[string]int{
		"recon.simplerecon": 8,
		"recon.subfinder":   5,
		"recon.whois":       1,
		"recon.dig":         1,
		"recon.openssl":     1,
		"web.waybackurls":   3,
		"web.paramspider":   5,
		"recon.dnsx":        3,
		"scan.naabu":        8,
		"web.httpx":         4,
		"recon.takeover":    2,
		"web.whatweb":       4,
		"web.uro":           1,
		"web.unfurl":        1,
		"web.sensitive":     3,
		"web.graphql":       2,
		"web.nuclei":        20,
		"web.katana":        10,
		"web.testssl":       5,
		"web.corsy":         5,
		"web.arjun":         8,
		"web.kxss":          5,
		"web.dalfox":        10,
		"web.wpscan":        8,
		"web.ssti":          3,
		"web.openredirect":  3,
		"web.verbtamper":    4,
		"web.jwtaudit":      1,
		"secret.trufflehog": 5,
		"secret.gitleaks":   3,
	}
	if d, ok := durs[id]; ok {
		return d
	}
	return 3
}

func blockedModules(profile string) []string {
	if profile == "aggressive" || profile == "deep" {
		return []string{}
	}
	return []string{"sqlmap", "brute-force", "intrusive-fuzzing"}
}
