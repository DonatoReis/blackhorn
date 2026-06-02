package modules

import (
	"encoding/json"
	"fmt"
	"time"
)

type SubfinderModule struct{}

type subfinderLine struct {
	Host   string `json:"host"`
	Source string `json:"source"`
	IP     string `json:"ip"`
}

func (m *SubfinderModule) ID() string         { return "recon.subfinder" }
func (m *SubfinderModule) Name() string        { return "Subfinder" }
func (m *SubfinderModule) BinaryName() string  { return "subfinder" }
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
	args := []string{
		"-d", domain,
		"-json",
		"-silent",
		"-all",       // usa todas as fontes disponíveis (crt.sh, virustotal, alienvault, etc.)
		"-recursive", // expande subdomains descobertos recursivamente
		"-timeout", "30",
		"-t", "10",
		"-max-time", "4", // cap de 4 min total
	}
	return &Command{
		Binary:       "subfinder",
		Args:         args,
		Timeout:      5 * time.Minute,
		RateLimitKey: domain,
	}, nil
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
