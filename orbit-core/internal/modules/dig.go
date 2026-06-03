package modules

import (
	"net"
	"strings"
	"time"
)

// digState acumula registros relevantes para análise no OnComplete.
type digState struct {
	hasMX    bool
	hasSPF   bool
	weakSPF  bool // termina em +all em vez de -all/~all
	hasDMARC bool
}

// DigModule executa dig para resolver registros DNS (A, MX, NS, TXT, CNAME).
// Saída: texto plano — uma entrada por linha com +short.
type DigModule struct{}

func (m *DigModule) ID() string           { return "recon.dig" }
func (m *DigModule) Name() string         { return "dig" }
func (m *DigModule) BinaryName() string   { return "dig" }
func (m *DigModule) Intensity() Intensity { return IntensityPassive }

func (m *DigModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *DigModule) Produces() []ContextKey      { return []ContextKey{KeyIPs} }

func (m *DigModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	domain := ctx.RootDomain
	moduleID := m.ID()
	records := []struct {
		key  string
		name string
	}{
		{"a", "A"},
		{"mx", "MX"},
		{"ns", "NS"},
		{"txt", "TXT"},
		{"cname", "CNAME"},
	}
	args := []string{
		// +noall+answer emite apenas a seção ANSWER — sem noise de AUTHORITY/ADDITIONAL
		"+noall", "+answer",
	}
	enabled := 0
	for _, record := range records {
		if optionBool(ctx, moduleID, record.key, true) {
			args = append(args, domain, record.name)
			enabled++
		}
	}
	if enabled == 0 {
		args = append(args, domain, "A")
	}
	return &Command{
		Binary:  "dig",
		Args:    args,
		Timeout: time.Duration(optionInt(ctx, moduleID, "timeout", 30, 5, 180)) * time.Second,
	}, nil
}

// ParseLine processa formato +noall+answer do dig:
// "domain.  300  IN  A    1.2.3.4"
// "domain.  300  IN  MX   10 mail.domain."
// "domain.  300  IN  TXT  \"v=spf1 ...\""
func (m *DigModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, ";") {
		return nil, nil
	}

	// Formato: <name> <ttl> <class> <type> <value...>
	fields := strings.Fields(line)
	if len(fields) < 5 {
		return nil, nil
	}
	recordType := strings.ToUpper(fields[3])
	value := strings.Join(fields[4:], " ")

	switch recordType {
	case "A", "AAAA":
		ip := net.ParseIP(value)
		if ip == nil {
			return nil, nil
		}
		if ip.IsPrivate() || ip.IsLoopback() {
			return nil, nil
		}
		return &Output{
			Type:       OutputAsset,
			AssetType:  "ip",
			Value:      ip.String(),
			Properties: map[string]any{"source": "dig", "record_type": recordType},
		}, nil

	case "MX", "NS", "CNAME":
		// Remove trailing dot do FQDN
		value = strings.TrimSuffix(value, ".")
		// MX tem prioridade no início: "10 mail.example.com"
		if recordType == "MX" {
			if parts := strings.SplitN(value, " ", 2); len(parts) == 2 {
				value = parts[1]
			}
		}
		return &Output{
			Type:       OutputAsset,
			AssetType:  "dns_record",
			Value:      strings.ToLower(value),
			Properties: map[string]any{"source": "dig", "record_type": recordType},
		}, nil

	case "TXT":
		value = strings.Trim(value, `"`)
		subtype := "txt"
		if strings.HasPrefix(value, "v=spf1") {
			subtype = "spf"
		} else if strings.HasPrefix(value, "v=DMARC1") {
			subtype = "dmarc"
		}
		return &Output{
			Type:      OutputAsset,
			AssetType: "dns_record",
			Value:     value,
			Properties: map[string]any{
				"source":      "dig",
				"record_type": "TXT",
				"subtype":     subtype,
			},
		}, nil
	}

	return nil, nil
}

func (m *DigModule) OnComplete(ctx *ScanContext, outputs []Output) []Output {
	var state digState
	for _, o := range outputs {
		if o.AssetType != "dns_record" {
			continue
		}
		switch o.Properties["subtype"] {
		case "spf":
			state.hasSPF = true
			// SPF que termina em +all permite qualquer servidor enviar e-mail como o domínio
			if strings.HasSuffix(o.Value, "+all") {
				state.weakSPF = true
			}
		case "dmarc":
			state.hasDMARC = true
		}
		if rt, _ := o.Properties["record_type"].(string); rt == "MX" {
			state.hasMX = true
		}
	}

	var extra []Output
	domain := ctx.RootDomain

	if state.hasMX && !state.hasSPF {
		extra = append(extra, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "Missing SPF Record",
				Description: "The domain has MX records but no SPF TXT record, allowing email spoofing.",
				Severity:    "medium",
				Host:        domain,
				Confidence:  "high",
				Tags:        []string{"email", "spf", "misconfig"},
				Remediation: "Add TXT: v=spf1 include:<your-provider> -all",
			},
		})
	} else if state.weakSPF {
		extra = append(extra, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "Weak SPF Policy (+all)",
				Description: "The SPF record uses +all, meaning any server can send email as this domain. This completely negates SPF protection.",
				Severity:    "high",
				Host:        domain,
				Confidence:  "high",
				Tags:        []string{"email", "spf", "misconfiguration"},
				Remediation: "Change SPF record to end with -all (hard fail) or ~all (soft fail).",
			},
		})
	}

	if state.hasMX && !state.hasDMARC {
		extra = append(extra, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title:       "Missing DMARC Record",
				Description: "The domain has MX records but no DMARC policy, enabling email spoofing without enforcement.",
				Severity:    "low",
				Host:        domain,
				Confidence:  "high",
				Tags:        []string{"email", "dmarc", "misconfig"},
				Remediation: "Add TXT at _dmarc." + domain + ": v=DMARC1; p=quarantine; rua=mailto:dmarc@" + domain,
			},
		})
	}

	return extra
}
