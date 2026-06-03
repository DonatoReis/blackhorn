package modules

import (
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// ParamSpiderModule descobre URLs com parâmetros via Wayback Archive (devanshbatham/ParamSpider).
//
// Quando há subdomínios descobertos (stage 0 concluído), usa:
//
//	paramspider -l <file-com-todos-subdomínios> -s
//
// Quando só há o root domain disponível, usa:
//
//	paramspider -d <root-domain> -s
//
// Saída: uma URL por linha com parâmetros originais (ex: https://acme.com/page.php?id=FUZZ)
type ParamSpiderModule struct{}

var ansiEscape = regexp.MustCompile(`\x1b\[[0-9;]*m`)

func (m *ParamSpiderModule) ID() string           { return "web.paramspider" }
func (m *ParamSpiderModule) Name() string         { return "paramspider" }
func (m *ParamSpiderModule) BinaryName() string   { return "paramspider" }
func (m *ParamSpiderModule) Intensity() Intensity { return IntensityPassive }

func (m *ParamSpiderModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *ParamSpiderModule) Produces() []ContextKey      { return []ContextKey{KeyWebEndpoints} }

func (m *ParamSpiderModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	workDir := ""
	if ctx != nil && ctx.DataDir != "" {
		scanID := ctx.ScanID
		if scanID == "" {
			scanID = "manual"
		}
		workDir = filepath.Join(ctx.DataDir, "tmp", "paramspider", scanID)
	}

	moduleID := m.ID()
	stream := optionBool(ctx, moduleID, "stream", true)
	excludeSources := optionString(ctx, moduleID, "exclude_sources", "waybackmachine")
	var args []string
	// Se há subdomínios, usa -l para cobrir todos de uma só invocação.
	// StdinFilePlaceholder é substituído pelo executor por um arquivo temporário
	// contendo uma entrada por linha.
	//
	// --exclude-sources waybackmachine: evita duplicar resultados com waybackurls
	// que já roda no mesmo stage e consulta a mesma fonte Wayback Machine.
	if len(ctx.Subdomains) > 1 {
		args = []string{"-l", StdinFilePlaceholder}
	} else {
		// Sem lista: usa o root domain diretamente (sem stdin).
		args = []string{"-d", ctx.RootDomain}
	}
	if stream {
		args = append(args, "-s")
	}
	if excludeSources != "" {
		args = append(args, "--exclude-sources", excludeSources)
	}

	return &Command{
		Binary:  "paramspider",
		Args:    args,
		Timeout: 3 * time.Minute, // mais domínios → mais tempo
		WorkDir: workDir,
	}, nil
}

// logPrefixes filtra linhas de status/banner do paramspider que não são URLs.
var paramspiderLogPrefixes = []string{
	"[*]", "[+]", "[-]", "[!]", "[INFO]", "[ERROR]", "[WARNING]",
	"fetching", "visiting", "scanning", "testing", "querying",
	"total", "found", "done", "finished", "saved",
}

func (m *ParamSpiderModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(ansiEscape.ReplaceAllString(line, ""))
	if line == "" {
		return nil, nil
	}
	// Rejeita linhas de log/banner
	lower := strings.ToLower(line)
	for _, prefix := range paramspiderLogPrefixes {
		if strings.HasPrefix(lower, strings.ToLower(prefix)) {
			return nil, nil
		}
	}
	if !strings.HasPrefix(line, "http://") && !strings.HasPrefix(line, "https://") {
		return nil, nil
	}
	// Descarta URLs sem parâmetros (paramspider foca em URLs com params)
	if !strings.Contains(line, "?") && !strings.Contains(line, "FUZZ") {
		return nil, nil
	}
	return &Output{
		Type:       OutputURL,
		AssetType:  "url",
		Value:      line,
		Properties: map[string]any{"source": "paramspider", "has_params": true},
	}, nil
}

func (m *ParamSpiderModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

func (m *ParamSpiderModule) RetainOutputHistory() bool { return false }
