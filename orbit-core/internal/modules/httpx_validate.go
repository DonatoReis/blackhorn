package modules

import (
	"encoding/json"
	"strconv"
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
	moduleID := m.ID()
	args := []string{
		"-list", StdinFilePlaceholder,
		"-json", "-silent",
		"-title",
		"-status-code",
		"-content-length",
		"-word-count",
	}
	if optionBool(ctx, moduleID, "follow_redirects", true) {
		args = append(args, "-follow-redirects")
	}
	args = append(args,
		"-timeout", strconv.Itoa(optionInt(ctx, moduleID, "timeout", 8, 2, 60)),
		"-rate-limit", strconv.Itoa(optionInt(ctx, moduleID, "rate_limit", rateLimitValue(ctx, 40), 1, 1000)),
		"-threads", strconv.Itoa(optionInt(ctx, moduleID, "threads", 20, 1, 200)),
		"-retries", strconv.Itoa(optionInt(ctx, moduleID, "retries", 0, 0, 10)),
	)
	return &Command{
		Binary:       "httpx",
		Args:         args,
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

func (m *HttpxValidateModule) RetainOutputHistory() bool { return false }
