package modules

import (
	"encoding/json"
	"time"
)

// HttpxValidateModule é um segundo passe de httpx leve, executado após waybackurls e katana.
// Valida URLs históricas/crawleadas antes de passá-las para os módulos de ataque (nuclei, dalfox, etc.).
//
// Diferente do HttpxModule principal (stage 1), este módulo:
//   - Consome KeyURLs (saída de waybackurls/katana) em vez de KeySubdomains
//   - Usa flags mínimas: só status-code, title, word-count e content-length
//   - Filtra soft 404s com isSoft404 antes de promover para KeyWebEndpoints
//   - Timeout e concorrência reduzidos — é uma passada de filtro, não de descoberta
//
// O objetivo é bloquear URLs fantasma de chegarem ao nuclei/dalfox,
// eliminando a principal fonte de falsos positivos em scans de recon histórico.
type HttpxValidateModule struct{}

func (m *HttpxValidateModule) ID() string           { return "web.httpx_validate" }
func (m *HttpxValidateModule) Name() string         { return "httpx-validate" }
func (m *HttpxValidateModule) BinaryName() string   { return "httpx" }
func (m *HttpxValidateModule) Intensity() Intensity { return IntensitySafeActive }

func (m *HttpxValidateModule) Preconditions() []ContextKey { return []ContextKey{KeyURLs} }
func (m *HttpxValidateModule) Produces() []ContextKey      { return []ContextKey{KeyWebEndpoints} }

func (m *HttpxValidateModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	return &Command{
		Binary: "httpx",
		Args: []string{
			"-list", StdinFilePlaceholder,
			"-json", "-silent",
			"-title",
			"-status-code",
			"-content-length",
			"-word-count",
			"-follow-redirects",
			"-timeout", "8",
			"-rate-limit", rateLimitArg(ctx, 40),
			"-threads", "20",
			"-retries", "0",
		},
		Timeout:      3 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func (m *HttpxValidateModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}

	// httpx emite JSON por linha com -json
	var hl struct {
		URL           string `json:"url"`
		FinalURL      string `json:"final_url"`
		StatusCode    int    `json:"status_code"`
		ContentLength int    `json:"content_length"`
		Title         string `json:"title"`
		Words         int    `json:"words"`
	}
	if err := json.Unmarshal([]byte(line), &hl); err != nil {
		return nil, nil
	}
	if hl.URL == "" {
		return nil, nil
	}

	// Descarta não-200 — URLs históricas que já foram removidas.
	if hl.StatusCode != 200 && hl.StatusCode != 201 && hl.StatusCode != 204 {
		return nil, nil
	}

	// Descarta soft 404s — landing pages de "página não encontrada" com status 200.
	if isSoft404(hl.Title, hl.Words, hl.ContentLength) {
		return nil, nil
	}

	urlValue := hl.URL
	if hl.FinalURL != "" && hl.FinalURL != hl.URL {
		urlValue = hl.FinalURL
	}

	return &Output{
		Type:      OutputAsset,
		AssetType: "url",
		Value:     urlValue,
		Properties: map[string]any{
			"status_code":    hl.StatusCode,
			"title":          hl.Title,
			"content_length": hl.ContentLength,
			"words":          hl.Words,
			"source":         "httpx_validate",
		},
	}, nil
}

func (m *HttpxValidateModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }
