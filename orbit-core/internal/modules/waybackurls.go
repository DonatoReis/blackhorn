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

func (m *WaybackURLsModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{
		Binary:       "waybackurls",
		Args:         []string{},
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
		Type:      OutputURL,
		AssetType: "url",
		Value:     line,
		Properties: props,
	}, nil
}

func (m *WaybackURLsModule) OnComplete(_ *ScanContext, _ []Output) []Output {
	return nil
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
