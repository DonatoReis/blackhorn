package modules

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"
)

type GitleaksModule struct{}

type gitleaksResult struct {
	Description string   `json:"Description"`
	StartLine   int      `json:"StartLine"`
	EndLine     int      `json:"EndLine"`
	StartColumn int      `json:"StartColumn"`
	EndColumn   int      `json:"EndColumn"`
	Match       string   `json:"Match"`
	Secret      string   `json:"Secret"`
	File        string   `json:"File"`
	Commit      string   `json:"Commit"`
	Entropy     float64  `json:"Entropy"`
	Author      string   `json:"Author"`
	Email       string   `json:"Email"`
	Date        string   `json:"Date"`
	Message     string   `json:"Message"`
	Tags        []string `json:"Tags"`
	RuleID      string   `json:"RuleID"`
	Fingerprint string   `json:"Fingerprint"`
}

func (m *GitleaksModule) ID() string           { return "secret.gitleaks" }
func (m *GitleaksModule) Name() string         { return "Gitleaks" }
func (m *GitleaksModule) BinaryName() string   { return "gitleaks" }
func (m *GitleaksModule) Intensity() Intensity { return IntensitySafeActive }

func (m *GitleaksModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *GitleaksModule) Produces() []ContextKey      { return []ContextKey{KeySecrets} }

func (m *GitleaksModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	if ctx.TargetType != "repository" {
		return nil, fmt.Errorf("gitleaks: only applicable for repository targets")
	}
	moduleID := m.ID()
	args := []string{"detect", "--source", ctx.RawInput, "--report-format", "json", "--report-path", "/dev/stdout", "--no-banner"}
	if redact := optionInt(ctx, moduleID, "redact_percent", 100, 0, 100); redact > 0 {
		args = append(args, "--redact="+strconv.Itoa(redact))
	}
	if maxTargetMB := optionInt(ctx, moduleID, "max_target_mb", 0, 0, 1024); maxTargetMB > 0 {
		args = append(args, "--max-target-megabytes", strconv.Itoa(maxTargetMB))
	}
	return &Command{
		Binary:       "gitleaks",
		Args:         args,
		Timeout:      10 * time.Minute,
		RateLimitKey: "gitleaks_global",
	}, nil
}

func (m *GitleaksModule) ParseLine(line string) (*Output, error) {
	if line == "" || line == "[" || line == "]" {
		return nil, nil
	}
	lineClean := line
	if len(lineClean) > 0 && (lineClean[0] == ',' || lineClean[0] == '[') {
		lineClean = lineClean[1:]
	}

	var r gitleaksResult
	if err := json.Unmarshal([]byte(lineClean), &r); err != nil {
		return nil, nil
	}

	secret := r.Secret
	if len(secret) > 10 {
		secret = secret[:6] + "…REDACTED"
	}

	// Entropia alta (>4.5) indica segredo real — sobe confidence
	confidence := "medium"
	if r.Entropy > 4.5 {
		confidence = "high"
	}

	desc := fmt.Sprintf("Rule '%s' triggered.\nFile: %s, Line: %d", r.RuleID, r.File, r.StartLine)
	if r.Commit != "" {
		desc += fmt.Sprintf("\nCommit: %s", r.Commit[:minLen(8, len(r.Commit))])
	}
	if r.Author != "" {
		desc += fmt.Sprintf("\nAuthor: %s <%s>", r.Author, r.Email)
	}
	if r.Date != "" {
		desc += fmt.Sprintf("\nDate: %s", r.Date)
	}
	desc += fmt.Sprintf("\nEntropy: %.2f\nSecret (redacted): %s", r.Entropy, secret)

	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       fmt.Sprintf("Secret in git history: %s", r.Description),
			Description: desc,
			Severity:    "high",
			Host:        r.File,
			Confidence:  confidence,
			Remediation: "Revoke the exposed credential immediately. Remove from git history using: git filter-repo --path " + r.File + " --invert-paths",
			Tags:        append([]string{"secret", "git"}, r.Tags...),
			CveIDs:      []string{},
			CweIDs:      []string{"CWE-312"},
			References:  []string{},
		},
	}, nil
}

func minLen(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func (m *GitleaksModule) OnComplete(_ *ScanContext, _ []Output) []Output {
	return nil
}

func (m *GitleaksModule) RetainOutputHistory() bool { return false }
