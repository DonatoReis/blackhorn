package modules

import (
	"strings"
	"time"
)

// WhoisModule executa whois para coletar informações de registro de domínio.
type WhoisModule struct{}

func (m *WhoisModule) ID() string           { return "recon.whois" }
func (m *WhoisModule) Name() string         { return "whois" }
func (m *WhoisModule) BinaryName() string   { return "whois" }
func (m *WhoisModule) Intensity() Intensity { return IntensityPassive }

func (m *WhoisModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *WhoisModule) Produces() []ContextKey      { return []ContextKey{} }

func (m *WhoisModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	return &Command{
		Binary:  "whois",
		Args:    []string{ctx.RootDomain},
		Timeout: time.Duration(optionInt(ctx, moduleID, "timeout", 45, 5, 180)) * time.Second,
	}, nil
}

// whoisInfoKeys são campos informativos (não produzem assets individuais).
var whoisInfoKeys = []string{
	"domain name:", "domain:", "registry domain id:", "registrar whois server:",
	"registrar url:", "updated date:", "creation date:", "registry expiry date:",
	"registrar:", "registrar iana id:", "registrar abuse contact email:",
	"registrar abuse contact phone:", "domain status:", "name server:", "nameserver:",
	"nserver:", "dnssec:", "owner:", "ownerid:", "country:", "admin email:",
	"tech email:", "registrant email:", "created:", "changed:", "expires:", "expiry date:",
	"expiration date:", "admin-c:", "tech-c:", "mnt-by:", "status:",
}

func (m *WhoisModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "%") || strings.HasPrefix(line, "#") ||
		strings.HasPrefix(line, ">>>") || strings.HasPrefix(line, "NOTICE:") {
		return nil, nil
	}
	lower := strings.ToLower(line)
	for _, key := range whoisInfoKeys {
		if strings.HasPrefix(lower, key) {
			// Extrai valor após o separador ":"
			val := strings.TrimSpace(line[strings.Index(line, ":")+1:])
			if val == "" || val == "REDACTED FOR PRIVACY" || val == "Please query the RDDS" {
				return nil, nil
			}
			return &Output{
				Type:      OutputAsset,
				AssetType: "whois_record",
				Value:     line,
				Properties: map[string]any{
					"source": "whois",
					"field":  key[:len(key)-1], // remove ":"
					"value":  val,
				},
			}, nil
		}
	}
	return nil, nil
}

// OnComplete extrai emails de contato e nameservers para dns_record assets.
// Emails de registrar são úteis para OSINT; nameservers para takeover check.
func (m *WhoisModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	var extra []Output
	seenNS := make(map[string]bool)
	seenEmail := make(map[string]bool)
	for _, o := range outputs {
		if o.AssetType != "whois_record" {
			continue
		}
		lower := strings.ToLower(o.Value)
		// Nameservers
		for _, prefix := range []string{"name server:", "nameserver:", "nserver:"} {
			if strings.HasPrefix(lower, prefix) {
				ns := strings.TrimSpace(o.Value[len(prefix):])
				ns = strings.ToLower(strings.TrimSuffix(ns, "."))
				if ns != "" && !seenNS[ns] {
					seenNS[ns] = true
					extra = append(extra, Output{
						Type:      OutputAsset,
						AssetType: "dns_record",
						Value:     ns,
						Properties: map[string]any{
							"source":      "whois_ns",
							"record_type": "NS",
						},
					})
				}
			}
		}
		// Emails de contato (registrant, admin, tech)
		for _, prefix := range []string{"registrant email:", "admin email:", "tech email:"} {
			if strings.HasPrefix(lower, prefix) {
				email := strings.TrimSpace(o.Value[len(prefix):])
				email = strings.ToLower(email)
				if email != "" && strings.Contains(email, "@") && !seenEmail[email] {
					seenEmail[email] = true
					extra = append(extra, Output{
						Type:      OutputAsset,
						AssetType: "contact_email",
						Value:     email,
						Properties: map[string]any{
							"source": "whois",
						},
					})
				}
			}
		}
	}
	return extra
}
