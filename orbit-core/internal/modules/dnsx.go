package modules

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

type DnsxModule struct{}

type dnsxLine struct {
	Host       string   `json:"host"`
	Resolver   []string `json:"resolver"`
	A          []string `json:"a"`
	AAAA       []string `json:"aaaa"`
	CNAME      []string `json:"cname"`
	MX         []string `json:"mx"`
	NS         []string `json:"ns"`
	TXT        []string `json:"txt"`
	StatusCode string   `json:"status_code"`
}

func (m *DnsxModule) ID() string           { return "recon.dnsx" }
func (m *DnsxModule) Name() string         { return "dnsx" }
func (m *DnsxModule) BinaryName() string   { return "dnsx" }
func (m *DnsxModule) Intensity() Intensity { return IntensitySafeActive }

func (m *DnsxModule) Preconditions() []ContextKey { return []ContextKey{KeySubdomains} }
func (m *DnsxModule) Produces() []ContextKey      { return []ContextKey{KeyIPs} }

func (m *DnsxModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	args := []string{"-json", "-silent", "-resp"}
	for _, record := range []struct {
		key  string
		flag string
	}{
		{"a", "-a"},
		{"aaaa", "-aaaa"},
		{"cname", "-cname"},
		{"mx", "-mx"},
		{"ns", "-ns"},
		{"txt", "-txt"},
	} {
		if optionBool(ctx, moduleID, record.key, true) {
			args = append(args, record.flag)
		}
	}
	args = append(args,
		"-t", strconv.Itoa(optionInt(ctx, moduleID, "threads", 50, 1, 300)),
		"-retry", strconv.Itoa(optionInt(ctx, moduleID, "retry", 2, 0, 10)),
		"-rl", strconv.Itoa(optionInt(ctx, moduleID, "rate_limit", 200, 1, 2000)),
		"-wildcard-threshold", strconv.Itoa(optionInt(ctx, moduleID, "wildcard_threshold", 5, 1, 50)),
	)
	return &Command{
		Binary:       "dnsx",
		Args:         args,
		Timeout:      3 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func (m *DnsxModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var dl dnsxLine
	if err := json.Unmarshal([]byte(line), &dl); err != nil {
		return nil, nil
	}
	if dl.StatusCode != "NOERROR" && dl.StatusCode != "" {
		return nil, nil
	}

	props := map[string]any{
		"a":     dl.A,
		"aaaa":  dl.AAAA,
		"cname": dl.CNAME,
		"mx":    dl.MX,
		"ns":    dl.NS,
		"txt":   dl.TXT,
	}

	// Detecta ausência de registros de segurança de e-mail (SPF, DMARC)
	hasSPF, hasDMARC := false, false
	for _, txt := range dl.TXT {
		if strings.HasPrefix(txt, "v=spf1") {
			hasSPF = true
		}
		if strings.HasPrefix(txt, "v=DMARC1") {
			hasDMARC = true
		}
	}
	props["missing_spf"] = !hasSPF && len(dl.MX) > 0
	props["missing_dmarc"] = !hasDMARC && len(dl.MX) > 0

	// Marca CNAMEs para verificação de subdomain takeover
	if len(dl.CNAME) > 0 {
		props["cname_target"] = dl.CNAME[0]
	}

	return &Output{
		Type:       OutputAsset,
		AssetType:  "subdomain",
		Value:      dl.Host,
		Properties: props,
	}, nil
}

func (m *DnsxModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	var extra []Output
	seen := make(map[string]bool)
	emailMisconfig := make(map[string]struct{ spf, dmarc bool })

	for _, o := range outputs {
		// IPs do registro A
		if as, ok := o.Properties["a"]; ok {
			if ips, ok2 := as.([]string); ok2 {
				for _, ip := range ips {
					if !seen[ip] {
						seen[ip] = true
						extra = append(extra, Output{
							Type:      OutputAsset,
							AssetType: "ip",
							Value:     ip,
							Properties: map[string]any{
								"from":   o.Value,
								"source": "dnsx_a",
							},
						})
					}
				}
			}
		}
		// IPs do registro AAAA (IPv6)
		if as, ok := o.Properties["aaaa"]; ok {
			if ips, ok2 := as.([]string); ok2 {
				for _, ip := range ips {
					if !seen[ip] {
						seen[ip] = true
						extra = append(extra, Output{
							Type:      OutputAsset,
							AssetType: "ip",
							Value:     ip,
							Properties: map[string]any{
								"from":   o.Value,
								"source": "dnsx_aaaa",
							},
						})
					}
				}
			}
		}
		// Registros MX como dns_record para identificar provedores de email
		if mxs, ok := o.Properties["mx"]; ok {
			if records, ok2 := mxs.([]string); ok2 {
				for _, mx := range records {
					extra = append(extra, Output{
						Type:      OutputAsset,
						AssetType: "dns_record",
						Value:     mx,
						Properties: map[string]any{
							"from":   o.Value,
							"source": "dnsx_mx",
							"type":   "MX",
						},
					})
				}
			}
		}
		// Registros NS — nameservers são alvos de takeover
		if nss, ok := o.Properties["ns"]; ok {
			if records, ok2 := nss.([]string); ok2 {
				for _, ns := range records {
					extra = append(extra, Output{
						Type:      OutputAsset,
						AssetType: "dns_record",
						Value:     ns,
						Properties: map[string]any{
							"from":   o.Value,
							"source": "dnsx_ns",
							"type":   "NS",
						},
					})
				}
			}
		}
		// CNAME como asset separado — facilita detecção de subdomain takeover
		if cname, ok := o.Properties["cname_target"].(string); ok && cname != "" {
			if !seen["cname:"+cname] {
				seen["cname:"+cname] = true
				extra = append(extra, Output{
					Type:      OutputAsset,
					AssetType: "dns_record",
					Value:     cname,
					Properties: map[string]any{
						"from":   o.Value,
						"source": "dnsx_cname",
						"type":   "CNAME",
					},
				})
			}
		}
		// Acumula estado de SPF/DMARC por host
		if missing, ok := o.Properties["missing_spf"].(bool); ok {
			s := emailMisconfig[o.Value]
			s.spf = missing
			emailMisconfig[o.Value] = s
		}
		if missing, ok := o.Properties["missing_dmarc"].(bool); ok {
			s := emailMisconfig[o.Value]
			s.dmarc = missing
			emailMisconfig[o.Value] = s
		}
	}

	// Emite findings para ausência de SPF/DMARC quando há MX configurado
	for host, state := range emailMisconfig {
		if state.spf {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       "Missing SPF Record",
					Description: "The domain has MX records but no SPF TXT record. This allows anyone to send email as this domain.",
					Severity:    "medium",
					Host:        host,
					Confidence:  "high",
					Tags:        []string{"email", "spf", "misconfig"},
					Remediation: "Add a TXT record: v=spf1 include:<your-provider> -all",
				},
			})
		}
		if state.dmarc {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       "Missing DMARC Record",
					Description: "The domain has MX records but no DMARC policy. Email spoofing may be possible.",
					Severity:    "low",
					Host:        host,
					Confidence:  "high",
					Tags:        []string{"email", "dmarc", "misconfig"},
					Remediation: "Add a TXT record at _dmarc." + host + ": v=DMARC1; p=quarantine; rua=mailto:dmarc@" + host,
				},
			})
		}
	}

	return extra
}
