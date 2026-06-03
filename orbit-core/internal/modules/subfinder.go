package modules

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type SubfinderModule struct{}

type subfinderLine struct {
	Host   string `json:"host"`
	Source string `json:"source"`
	IP     string `json:"ip"`
}

func (m *SubfinderModule) ID() string         { return "recon.subfinder" }
func (m *SubfinderModule) Name() string       { return "Subfinder" }
func (m *SubfinderModule) BinaryName() string { return "subfinder" }

// Passive: subfinder consulta apenas APIs e bases de dados externas (crt.sh, Shodan, etc.)
// sem enviar requisições diretamente ao alvo. Deve rodar em todos os perfis incluindo passive/stealth.
func (m *SubfinderModule) Intensity() Intensity { return IntensityPassive }

func (m *SubfinderModule) Preconditions() []ContextKey {
	return []ContextKey{KeyRootDomain}
}

func (m *SubfinderModule) Produces() []ContextKey {
	return []ContextKey{KeySubdomains, KeyIPs}
}

func (m *SubfinderModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	domain := ctx.RootDomain
	if domain == "" {
		return nil, fmt.Errorf("subfinder: root_domain not set")
	}
	moduleID := m.ID()
	args := []string{
		"-d", domain,
		"-json",
		"-silent",
	}
	if optionBool(ctx, moduleID, "all_sources", true) {
		args = append(args, "-all")
	}
	if optionBool(ctx, moduleID, "recursive", true) {
		args = append(args, "-recursive")
	}
	args = append(args,
		"-timeout", fmt.Sprint(optionInt(ctx, moduleID, "timeout", 30, 5, 120)),
		"-t", fmt.Sprint(optionInt(ctx, moduleID, "threads", 10, 1, 100)),
		"-max-time", fmt.Sprint(optionInt(ctx, moduleID, "max_time", 4, 1, 30)),
	)
	cleanupPaths := []string{}
	if providerConfig := optionString(ctx, moduleID, "provider_config_path", ""); providerConfig != "" {
		args = append(args, "-pc", providerConfig)
	} else if providerConfig, cleanupPath, err := writeSubfinderProviderConfig(ctx, moduleID); err != nil {
		return nil, err
	} else if providerConfig != "" {
		args = append(args, "-pc", providerConfig)
		cleanupPaths = append(cleanupPaths, cleanupPath)
	}
	return &Command{
		Binary:       "subfinder",
		Args:         args,
		Timeout:      5 * time.Minute,
		RateLimitKey: domain,
		CleanupPaths: cleanupPaths,
	}, nil
}

func writeSubfinderProviderConfig(ctx *ScanContext, moduleID string) (string, string, error) {
	if ctx == nil {
		return "", "", nil
	}
	var b strings.Builder
	for _, provider := range subfinderProviderDefinitions {
		tokens := splitProviderTokens(secretString(ctx, moduleID, "provider_"+provider.Name))
		if len(tokens) == 0 {
			continue
		}
		b.WriteString(provider.Name)
		b.WriteString(":\n")
		for _, token := range tokens {
			b.WriteString("  - ")
			b.WriteString(strconv.Quote(token))
			b.WriteByte('\n')
		}
	}
	if b.Len() == 0 {
		return "", "", nil
	}
	tempDir, err := os.MkdirTemp("", "orbit-subfinder-provider-*")
	if err != nil {
		return "", "", fmt.Errorf("subfinder provider config temp dir: %w", err)
	}
	path := filepath.Join(tempDir, "provider-config.yaml")
	if err := os.WriteFile(path, []byte(b.String()), 0o600); err != nil {
		_ = os.RemoveAll(tempDir)
		return "", "", fmt.Errorf("subfinder provider config write: %w", err)
	}
	return path, tempDir, nil
}

func splitProviderTokens(value string) []string {
	value = strings.TrimSpace(value)
	if value == "" || value == "configured" {
		return nil
	}
	fields := strings.FieldsFunc(value, func(r rune) bool {
		return r == '\n' || r == '\r' || r == ','
	})
	tokens := make([]string, 0, len(fields))
	for _, field := range fields {
		if token := strings.TrimSpace(field); token != "" {
			tokens = append(tokens, token)
		}
	}
	return tokens
}

func (m *SubfinderModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var sl subfinderLine
	if err := json.Unmarshal([]byte(line), &sl); err != nil {
		// fallback: linha plana sem JSON
		return &Output{
			Type:      OutputAsset,
			AssetType: "subdomain",
			Value:     line,
		}, nil
	}
	props := map[string]any{"source": sl.Source}
	if sl.IP != "" {
		props["ip"] = sl.IP
	}
	return &Output{
		Type:       OutputAsset,
		AssetType:  "subdomain",
		Value:      sl.Host,
		Properties: props,
	}, nil
}

// OnComplete emite IPs resolvidos pelo subfinder como assets ip separados.
// O subfinder já faz resolução DNS durante a descoberta — aproveitar esses IPs
// evita uma rodada extra de resolução no dnsx para hosts já conhecidos.
func (m *SubfinderModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	var extra []Output
	seen := make(map[string]bool)
	for _, o := range outputs {
		if o.AssetType != "subdomain" {
			continue
		}
		ip, _ := o.Properties["ip"].(string)
		if ip == "" || seen[ip] {
			continue
		}
		seen[ip] = true
		extra = append(extra, Output{
			Type:      OutputAsset,
			AssetType: "ip",
			Value:     ip,
			Properties: map[string]any{
				"from":   o.Value,
				"source": "subfinder_resolved",
			},
		})
	}
	return extra
}
