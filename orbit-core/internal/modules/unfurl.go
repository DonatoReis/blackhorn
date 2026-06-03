package modules

import (
	"strings"
	"time"
)

// UnfurlModule extrai domínios únicos das URLs coletadas usando unfurl (tomnomnom/unfurl).
// Invocação: cat urls | unfurl domains
// Saída: um domínio/host por linha — alimenta KeySubdomains.
type UnfurlModule struct{}

func (m *UnfurlModule) ID() string           { return "web.unfurl" }
func (m *UnfurlModule) Name() string         { return "unfurl" }
func (m *UnfurlModule) BinaryName() string   { return "unfurl" }
func (m *UnfurlModule) Intensity() Intensity { return IntensityPassive }

func (m *UnfurlModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *UnfurlModule) Produces() []ContextKey      { return []ContextKey{KeySubdomains} }

func (m *UnfurlModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	args := []string{}
	if optionBool(ctx, moduleID, "unique", false) {
		args = append(args, "-u")
	}
	if optionBool(ctx, moduleID, "verbose", false) {
		args = append(args, "-v")
	}
	args = append(args, "domains")

	return &Command{
		Binary:  "unfurl",
		Args:    args,
		Timeout: time.Duration(optionInt(ctx, moduleID, "timeout", 60, 10, 300)) * time.Second,
	}, nil
}

// thirdPartyDomainSuffixes são domínios de terceiros frequentemente extraídos por unfurl
// mas que nunca pertencem ao alvo. Incluem CDNs, analytics, tag managers e frameworks.
// Rejeitá-los aqui evita que alimentem o contexto como subdomínios do alvo.
var thirdPartyDomainSuffixes = []string{
	// CDNs
	"cloudfront.net", "akamaihd.net", "akamai.net", "fastly.net", "cloudflare.com",
	"cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com",
	// Analytics / tracking
	"google-analytics.com", "googletagmanager.com", "googlesyndication.com",
	"doubleclick.net", "facebook.net", "facebook.com", "twitter.com",
	"analytics.google.com", "analytics.yahoo.com", "hotjar.com", "segment.io",
	"segment.com", "amplitude.com", "mixpanel.com", "heap.io",
	// Ad networks
	"adnxs.com", "ads.yahoo.com", "adsystem.amazon.com", "criteo.com",
	// Support / chat
	"intercom.io", "zendesk.com", "hubspot.com", "salesforce.com",
	// Dev infrastructure
	"amazonaws.com", "azureedge.net", "azure.com", "googleapis.com",
	"gstatic.com", "jquery.com",
}

func (m *UnfurlModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(strings.ToLower(line))
	if line == "" {
		return nil, nil
	}
	// rejeita strings sem ponto — unfurl pode emitir "localhost", "mail", etc.
	if !strings.Contains(line, ".") {
		return nil, nil
	}
	// rejeita IPs — unfurl emite domínios, não IPs
	if strings.Count(line, ".") == 3 {
		allDigits := true
		for _, c := range strings.ReplaceAll(line, ".", "") {
			if c < '0' || c > '9' {
				allDigits = false
				break
			}
		}
		if allDigits {
			return nil, nil
		}
	}
	// Rejeita domínios de terceiros conhecidos — CDNs, analytics, tag managers.
	// O executor também faz scope check, mas rejeitar aqui evita DB pollution.
	for _, suffix := range thirdPartyDomainSuffixes {
		if line == suffix || strings.HasSuffix(line, "."+suffix) {
			return nil, nil
		}
	}
	return &Output{
		Type:       OutputAsset,
		AssetType:  "subdomain",
		Value:      line,
		Properties: map[string]any{"source": "unfurl"},
	}, nil
}

func (m *UnfurlModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

func (m *UnfurlModule) RetainOutputHistory() bool { return false }
