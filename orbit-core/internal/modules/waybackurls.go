package modules

import (
	"net/url"
	"strings"
	"time"
)

// WaybackURLsModule integra o waybackurls (tomnomnom) para descoberta de URLs históricas.
// Consulta Wayback Machine, Common Crawl e VirusTotal (se VT_API_KEY estiver definida).
//
// Invocação: echo <domain> | waybackurls
// Saída:     uma URL por linha em texto plano
//
// Os resultados alimentam KeyWebEndpoints, acelerando nuclei e katana ao
// partir de um conjunto de endpoints já conhecidos historicamente.
type WaybackURLsModule struct{}

func (m *WaybackURLsModule) ID() string           { return "web.waybackurls" }
func (m *WaybackURLsModule) Name() string         { return "waybackurls" }
func (m *WaybackURLsModule) BinaryName() string   { return "waybackurls" }
func (m *WaybackURLsModule) Intensity() Intensity { return IntensityPassive }

func (m *WaybackURLsModule) Preconditions() []ContextKey {
	// KeyRootDomain é suficiente — o executor injeta subdomínios via stdin quando disponíveis.
	// Não exigimos KeySubdomains para não bloquear o módulo em scans de target único.
	return []ContextKey{KeyRootDomain}
}

func (m *WaybackURLsModule) Produces() []ContextKey {
	return []ContextKey{KeyWebEndpoints, KeyURLs}
}

func (m *WaybackURLsModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	env := []string{}
	if token := secretString(ctx, m.ID(), "vt_api_key"); token != "" {
		env = append(env, "VT_API_KEY="+token)
	}
	return &Command{
		Binary:       "waybackurls",
		Args:         []string{},
		Env:          env,
		Timeout:      90 * time.Second,
		RateLimitKey: "waybackurls_global",
	}, nil
}

// ParseLine processa uma URL retornada pelo waybackurls.
// Filtra assets estáticos e normaliza URLs para reduzir ruído.
func (m *WaybackURLsModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if line == "" {
		return nil, nil
	}
	if !strings.HasPrefix(line, "http://") && !strings.HasPrefix(line, "https://") {
		return nil, nil
	}

	u, err := url.Parse(line)
	if err != nil || u.Host == "" {
		return nil, nil
	}
	if isStaticAsset(u.Path) {
		return nil, nil
	}

	props := map[string]any{
		"source": "waybackurls",
		"host":   u.Host,
		"path":   u.Path,
	}

	// Captura nomes de parâmetros únicos para alimentar arjun com params conhecidos
	if u.RawQuery != "" {
		var params []string
		for key := range u.Query() {
			params = append(params, key)
		}
		if len(params) > 0 {
			props["has_params"] = true
			props["param_names"] = params
		}
	}

	// Normaliza URL: remove valores de parâmetros (preserva estrutura para dedup no executor)
	props["path_signature"] = u.Host + u.Path

	return &Output{
		Type:       OutputURL,
		AssetType:  "url",
		Value:      line,
		Properties: props,
	}, nil
}

// OnComplete deduplica URLs por path signature e remove parâmetros de tracking.
// Waybackurls retorna muitas variantes do mesmo path com valores de parâmetros diferentes.
// Manter todas infla o input do nuclei/dalfox sem acrescentar cobertura real.
func (m *WaybackURLsModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	// Deduplicação por (host + path), preservando a URL com mais parâmetros únicos para cada path.
	// Tracking params (utm_*, _ga, fbclid, etc.) são removidos antes da deduplicação.
	type candidate struct {
		output    Output
		paramKeys int
	}
	best := make(map[string]candidate) // key = host+path
	for _, o := range outputs {
		if o.Type != OutputURL {
			continue
		}
		sig, _ := o.Properties["path_signature"].(string)
		if sig == "" {
			// Recalcula para outputs sem a propriedade
			u, err := url.Parse(o.Value)
			if err != nil {
				continue
			}
			sig = u.Host + u.Path
		}
		paramKeys := 0
		if names, ok := o.Properties["param_names"].([]string); ok {
			paramKeys = len(names)
		}
		prev, exists := best[sig]
		if !exists || paramKeys > prev.paramKeys {
			best[sig] = candidate{output: o, paramKeys: paramKeys}
		}
	}

	deduped := make([]Output, 0, len(best))
	for _, c := range best {
		// Remove parâmetros de tracking da URL antes de emitir
		c.output.Value = stripTrackingParams(c.output.Value)
		deduped = append(deduped, c.output)
	}
	return deduped
}

// trackingParams são parâmetros de analytics/tracking sem valor para recon.
var trackingPrefixes = []string{
	"utm_", "_ga", "fbclid", "gclid", "msclkid", "mc_eid", "yclid",
	"ref", "referrer", "_hsenc", "_hsmi", "vero_id", "mkt_tok",
}

// stripTrackingParams remove parâmetros de tracking da query string.
func stripTrackingParams(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil || u.RawQuery == "" {
		return rawURL
	}
	q := u.Query()
	for key := range q {
		lower := strings.ToLower(key)
		for _, prefix := range trackingPrefixes {
			if strings.HasPrefix(lower, prefix) {
				delete(q, key)
				break
			}
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

var staticExtensions = map[string]bool{
	".png": true, ".jpg": true, ".jpeg": true, ".gif": true,
	".svg": true, ".ico": true, ".webp": true, ".bmp": true,
	".woff": true, ".woff2": true, ".ttf": true, ".eot": true,
	".css": true, ".map": true,
	".pdf": true, ".zip": true, ".tar": true, ".gz": true,
	".mp4": true, ".mp3": true, ".avi": true, ".mov": true,
}

func isStaticAsset(path string) bool {
	lower := strings.ToLower(path)
	dot := strings.LastIndex(lower, ".")
	if dot < 0 {
		return false
	}
	ext := lower[dot:]
	// ignora query strings
	if q := strings.Index(ext, "?"); q >= 0 {
		ext = ext[:q]
	}
	return staticExtensions[ext]
}
