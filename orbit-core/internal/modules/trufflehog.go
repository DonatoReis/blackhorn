package modules

import (
	"encoding/json"
	"fmt"
	"time"
)

type TrufflehogModule struct{}

type trufflehogResult struct {
	SourceMetadata struct {
		Data struct {
			Git struct {
				Commit     string `json:"commit"`
				File       string `json:"file"`
				Email      string `json:"email"`
				Repository string `json:"repository"`
				Timestamp  string `json:"timestamp"`
				Line       int    `json:"line"`
			} `json:"Git"`
		} `json:"Data"`
	} `json:"SourceMetadata"`
	SourceID       int               `json:"SourceID"`
	SourceType     int               `json:"SourceType"`
	SourceName     string            `json:"SourceName"`
	DetectorType   int               `json:"DetectorType"`
	DetectorName   string            `json:"DetectorName"`
	DecoderName    string            `json:"DecoderName"`
	Verified       bool              `json:"Verified"`
	Raw            string            `json:"Raw"`
	RawV2          string            `json:"RawV2"`
	Redacted       string            `json:"Redacted"`
	ExtraData      map[string]string `json:"ExtraData"`
	StructuredData interface{}       `json:"StructuredData"`
}

func (m *TrufflehogModule) ID() string           { return "secret.trufflehog" }
func (m *TrufflehogModule) Name() string         { return "Trufflehog" }
func (m *TrufflehogModule) BinaryName() string   { return "trufflehog" }
func (m *TrufflehogModule) Intensity() Intensity { return IntensitySafeActive }

func (m *TrufflehogModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *TrufflehogModule) Produces() []ContextKey      { return []ContextKey{KeySecrets} }

func (m *TrufflehogModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	if ctx.TargetType != "repository" && ctx.TargetType != "organization" {
		return nil, fmt.Errorf("trufflehog: not applicable for target type %s", ctx.TargetType)
	}
	target := ctx.RawInput

	// Target pode ser uma URL de repositório individual (https://github.com/org/repo)
	// ou um nome de organização (org). Detecta pelo prefixo.
	isRepo := len(target) > 8 && (target[:8] == "https://" || target[:7] == "http://")
	moduleID := m.ID()
	concurrency := fmt.Sprint(optionInt(ctx, moduleID, "concurrency", 4, 1, 64))

	var args []string
	if isRepo {
		// Repositório individual: usa subcomando "git" com a URL completa
		args = []string{
			"git", target,
			"--json",
		}
	} else {
		// Organização GitHub: usa subcomando "github --org"
		args = []string{
			"github", "--org", target,
			"--json",
		}
		if token := secretString(ctx, moduleID, "github_token"); token != "" {
			args = append(args, "--token", token)
		}
	}
	if optionBool(ctx, moduleID, "no_update", true) {
		args = append(args, "--no-update")
	}
	if optionBool(ctx, moduleID, "only_verified", true) {
		args = append(args, "--only-verified")
	}
	args = append(args, "--concurrency", concurrency)

	return &Command{
		Binary:       "trufflehog",
		Args:         args,
		Timeout:      15 * time.Minute,
		RateLimitKey: "trufflehog_global",
	}, nil
}

func (m *TrufflehogModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var r trufflehogResult
	if err := json.Unmarshal([]byte(line), &r); err != nil {
		return nil, nil
	}

	severity := "high"
	confidence := "medium"
	if r.Verified {
		severity = "critical"
		confidence = "confirmed"
	}

	redacted := r.Redacted
	if redacted == "" {
		redacted = r.Raw
		if len(redacted) > 20 {
			redacted = redacted[:10] + "…REDACTED"
		}
	}

	git := r.SourceMetadata.Data.Git
	desc := fmt.Sprintf("Credential type '%s' found", r.DetectorName)
	if git.File != "" {
		desc += " in file: " + git.File
	}
	if git.Commit != "" {
		desc += ", commit: " + git.Commit[:min(8, len(git.Commit))]
	}
	if git.Email != "" {
		desc += ", author: " + git.Email
	}
	desc += fmt.Sprintf(". Verified: %v. Value (redacted): %s", r.Verified, redacted)
	if r.Verified {
		desc += "\n\nThis credential is LIVE and confirmed to authenticate successfully."
	}

	host := r.SourceName
	if git.Repository != "" {
		host = git.Repository
	}

	return &Output{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title:       fmt.Sprintf("Secret exposed: %s", r.DetectorName),
			Description: desc,
			Severity:    severity,
			Host:        host,
			Confidence:  confidence,
			Remediation: "Revoke this credential immediately. Rotate all related secrets. Audit git history for other exposures using: git filter-repo",
			Tags:        []string{"secret", "credential", r.DetectorName},
			CveIDs:      []string{},
			CweIDs:      []string{"CWE-312", "CWE-798"},
			References:  []string{},
		},
	}, nil
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func (m *TrufflehogModule) OnComplete(_ *ScanContext, _ []Output) []Output {
	return nil
}

func (m *TrufflehogModule) RetainOutputHistory() bool { return false }
