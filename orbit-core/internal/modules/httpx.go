package modules

import (
	"encoding/json"
	"strconv"
	"time"
)

type HttpxModule struct{}

type httpxLine struct {
	URL           string   `json:"url"`
	Host          string   `json:"host"`
	IPs           []string `json:"a"`       // IPs resolvidos (campo real do httpx JSON)
	HostIP        string   `json:"host_ip"` // fallback em versões antigas
	StatusCode    int      `json:"status_code"`
	ContentLength int      `json:"content_length"`
	Title         string   `json:"title"`
	Tech          []string `json:"tech"`
	WebServer     string   `json:"webserver"`
	CDN           string   `json:"cdn"`
	Location      string   `json:"location"`  // header Location em redirects
	FinalURL      string   `json:"final_url"` // URL após redirects
	TLS           *struct {
		Host       string `json:"host"`
		Expired    bool   `json:"expired"`
		SelfSigned bool   `json:"self_signed"`
		NotAfter   string `json:"not_after"`
	} `json:"tls"`
	Hash  map[string]string `json:"hash"` // {"body_md5": "...", "header_md5": "..."}
	Words int               `json:"words"`
	Lines int               `json:"lines"`
}

func (m *HttpxModule) ID() string           { return "web.httpx" }
func (m *HttpxModule) Name() string         { return "httpx" }
func (m *HttpxModule) BinaryName() string   { return "httpx" }
func (m *HttpxModule) Intensity() Intensity { return IntensitySafeActive }

func (m *HttpxModule) Preconditions() []ContextKey { return []ContextKey{KeySubdomains} }
func (m *HttpxModule) Produces() []ContextKey      { return []ContextKey{KeyWebEndpoints, KeyTechnologies} }

func (m *HttpxModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	args := []string{
		"-json", "-silent",
		"-title", "-tech-detect", "-status-code", "-web-server",
		"-content-length",
		"-ip",
		"-location",
	}
	if optionBool(ctx, moduleID, "follow_redirects", true) {
		args = append(args, "-follow-redirects")
	}
	args = append(args,
		"-tls-grab",
		"-hash", "md5",
		"-word-count",
	)
	if optionBool(ctx, moduleID, "random_agent", true) {
		args = append(args, "-random-agent")
	}
	args = append(args,
		"-timeout", strconv.Itoa(optionInt(ctx, moduleID, "timeout", 10, 2, 60)),
		"-rate-limit", strconv.Itoa(optionInt(ctx, moduleID, "rate_limit", rateLimitValue(ctx, 50), 1, 1000)),
		"-threads", strconv.Itoa(optionInt(ctx, moduleID, "threads", 25, 1, 200)),
		"-retries", strconv.Itoa(optionInt(ctx, moduleID, "retries", 1, 0, 10)),
	)
	return &Command{
		Binary:       "httpx",
		Args:         args,
		Timeout:      4 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func (m *HttpxModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var hl httpxLine
	if err := json.Unmarshal([]byte(line), &hl); err != nil {
		return nil, nil
	}
	if hl.URL == "" {
		return nil, nil
	}
	// Descarta soft 404s antes de promover ao contexto — reduz falsos positivos downstream.
	if isSoft404(hl.Title, hl.Words, hl.ContentLength) {
		return nil, nil
	}
	// Descarta auth walls (páginas de login com status 200) — não são recursos úteis para recon.
	// httpx não captura body por padrão; a verificação é feita apenas pelo título.
	if isAuthWall(hl.Title, "") {
		return nil, nil
	}
	// usa final_url quando httpx seguiu redirects
	urlValue := hl.URL
	if hl.FinalURL != "" && hl.FinalURL != hl.URL {
		urlValue = hl.FinalURL
	}
	props := map[string]any{
		"status_code":    hl.StatusCode,
		"title":          hl.Title,
		"tech":           hl.Tech,
		"web_server":     hl.WebServer,
		"cdn":            hl.CDN,
		"content_length": hl.ContentLength,
		"location":       hl.Location,
		"words":          hl.Words,
		"lines":          hl.Lines,
	}
	// Campo IP: httpx emite "a": ["1.2.3.4"] nas versões recentes; fallback para "host_ip"
	if len(hl.IPs) > 0 {
		props["ip"] = hl.IPs[0]
	} else if hl.HostIP != "" {
		props["ip"] = hl.HostIP
	}
	if bodyMD5 := hl.Hash["body_md5"]; bodyMD5 != "" {
		props["body_hash"] = bodyMD5
	}
	if hl.TLS != nil {
		props["tls_expired"] = hl.TLS.Expired
		props["tls_self_signed"] = hl.TLS.SelfSigned
		if hl.TLS.NotAfter != "" {
			props["tls_not_after"] = hl.TLS.NotAfter
		}
	}
	return &Output{
		Type:       OutputAsset,
		AssetType:  "url",
		Value:      urlValue,
		Properties: props,
	}, nil
}

func (m *HttpxModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	var extra []Output
	for _, o := range outputs {
		if o.AssetType != "url" {
			continue
		}
		// Finding para TLS expirado
		if expired, ok := o.Properties["tls_expired"].(bool); ok && expired {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       "Expired TLS Certificate",
					Description: "The TLS certificate for this host has expired. Browsers will display a security warning.",
					Severity:    "high",
					Host:        o.Value,
					Confidence:  "high",
					Tags:        []string{"tls", "certificate", "expired"},
					Remediation: "Renew the TLS certificate. Consider using Let's Encrypt for automated renewal.",
				},
			})
		}
		// Finding para TLS self-signed
		if selfSigned, ok := o.Properties["tls_self_signed"].(bool); ok && selfSigned {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       "Self-Signed TLS Certificate",
					Description: "This host uses a self-signed certificate, which cannot be validated by browsers and may be susceptible to MITM attacks.",
					Severity:    "medium",
					Host:        o.Value,
					Confidence:  "high",
					Tags:        []string{"tls", "certificate", "self-signed"},
					Remediation: "Replace the self-signed certificate with one issued by a trusted CA.",
				},
			})
		}
	}
	return extra
}
