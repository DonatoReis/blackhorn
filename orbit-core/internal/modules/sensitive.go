package modules

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// SensitiveModule detecta arquivos sensíveis e documentação de API expostos.
// Testa um catálogo curado de paths contra cada host descoberto.
//
// Categorias:
//   - API docs: swagger.json, openapi.yaml, redoc, api-docs...
//   - Config: .env, config.json, application.yml...
//   - Git: .git/config, .git/HEAD
//   - Spring Actuator: /actuator/env, /actuator/mappings...
//   - Backups: backup.sql, dump.sql, .DS_Store
type SensitiveModule struct{}

func (m *SensitiveModule) ID() string           { return "web.sensitive" }
func (m *SensitiveModule) Name() string         { return "sensitive" }
func (m *SensitiveModule) BinaryName() string   { return "" }
func (m *SensitiveModule) Intensity() Intensity { return IntensitySafeActive }

func (m *SensitiveModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *SensitiveModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

type sensitiveEntry struct {
	path     string
	title    string
	severity string // critical, high, medium, low
}

var sensitivePaths = []sensitiveEntry{
	// API Documentation — exposição do schema completo
	{"/swagger.json", "Swagger/OpenAPI Schema Exposed", "medium"},
	{"/swagger.yaml", "Swagger/OpenAPI Schema Exposed", "medium"},
	{"/swagger-ui.html", "Swagger UI Exposed", "medium"},
	{"/swagger-ui/", "Swagger UI Exposed", "medium"},
	{"/openapi.json", "OpenAPI Schema Exposed", "medium"},
	{"/openapi.yaml", "OpenAPI Schema Exposed", "medium"},
	{"/api-docs", "API Documentation Exposed", "medium"},
	{"/api-docs.json", "API Documentation Exposed", "medium"},
	{"/api/docs", "API Documentation Exposed", "medium"},
	{"/redoc", "ReDoc API Docs Exposed", "medium"},
	{"/v1/docs", "API v1 Docs Exposed", "low"},
	{"/v2/docs", "API v2 Docs Exposed", "low"},
	{"/explorer", "API Explorer Exposed", "low"},
	// Environment / Config — secrets exposure
	{"/.env", "Environment File Exposed", "critical"},
	{"/.env.local", "Environment File Exposed", "critical"},
	{"/.env.production", "Environment File Exposed", "critical"},
	{"/.env.staging", "Environment File Exposed", "high"},
	{"/.env.backup", "Environment File Exposed", "critical"},
	{"/config.json", "Config File Exposed", "high"},
	{"/config.js", "Config File Exposed", "high"},
	{"/config.yaml", "Config File Exposed", "high"},
	{"/settings.json", "Settings File Exposed", "high"},
	{"/application.properties", "Application Config Exposed", "high"},
	{"/application.yml", "Application Config Exposed", "high"},
	// Git / VCS — source code + secrets
	{"/.git/config", "Git Repository Config Exposed", "critical"},
	{"/.git/HEAD", "Git Repository Exposed", "high"},
	{"/.gitignore", "Gitignore Exposed", "low"},
	{"/.svn/entries", "SVN Repository Exposed", "high"},
	// Node / PHP / Python manifests
	{"/package.json", "Package Manifest Exposed", "low"},
	{"/composer.json", "Composer Manifest Exposed", "low"},
	{"/composer.lock", "Composer Lockfile Exposed", "low"},
	{"/requirements.txt", "Python Requirements Exposed", "low"},
	{"/wp-config.php", "WordPress Config Exposed", "critical"},
	{"/phpinfo.php", "PHP Info Exposed", "high"},
	// Spring Boot Actuator — frequent high-value in enterprise BBs
	{"/actuator", "Spring Actuator Exposed", "high"},
	{"/actuator/env", "Spring Actuator Env Exposed", "critical"},
	{"/actuator/mappings", "Spring Actuator Mappings Exposed", "high"},
	{"/actuator/httptrace", "Spring Actuator HTTP Trace Exposed", "high"},
	{"/actuator/beans", "Spring Actuator Beans Exposed", "medium"},
	{"/actuator/info", "Spring Actuator Info Exposed", "low"},
	// Server diagnostics
	{"/server-status", "Apache Server Status Exposed", "medium"},
	{"/server-info", "Apache Server Info Exposed", "medium"},
	{"/debug", "Debug Endpoint Exposed", "high"},
	{"/console", "Admin Console Exposed", "high"},
	{"/phpMyAdmin/", "phpMyAdmin Exposed", "high"},
	{"/phpmyadmin/", "phpMyAdmin Exposed", "high"},
	// Backups
	{"/backup.sql", "Database Backup Exposed", "critical"},
	{"/database.sql", "Database Dump Exposed", "critical"},
	{"/dump.sql", "Database Dump Exposed", "critical"},
	{"/backup.zip", "Backup Archive Exposed", "high"},
	{"/.DS_Store", "DS_Store File Exposed", "low"},
	// Log files
	{"/logs/error.log", "Error Log Exposed", "medium"},
	{"/error.log", "Error Log Exposed", "medium"},
}

func (m *SensitiveModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *SensitiveModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *SensitiveModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || len(ctx.WebEndpoints) == 0 {
		return nil
	}
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 8, 2, 60)
	maxHosts := optionInt(ctx, moduleID, "max_hosts", 10, 1, 200)
	includeLow := optionBool(ctx, moduleID, "include_low", true)
	requestCtx := scanContext(ctx)

	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	roots := hostRoots(ctx.WebEndpoints, maxHosts)
	if len(roots) == 0 && ctx.RootDomain != "" {
		roots = []string{"https://" + ctx.RootDomain, "http://" + ctx.RootDomain}
	}

	var findings []Output
	seen := make(map[string]struct{})

	// prober: detecta hosts wildcard-200 antes de testar paths sensíveis.
	// Reutiliza o mesmo prober para todos os paths de um dado host.
	prober := NewSoft404Prober(requestCtx, time.Duration(timeout)*time.Second)

	for _, base := range roots {
		// Verifica se o host retorna 200 para qualquer path (wildcard).
		// Se sim, qualquer finding deste host seria falso positivo.
		dummyURL := strings.TrimSuffix(base, "/") + "/orbit-baseline-check"
		_, isWildcard := prober.InvalidFingerprint(dummyURL)
		invalidFP, _ := prober.InvalidFingerprint(dummyURL)
		hostIsWildcard := isWildcard && invalidFP == wildcardSentinel

		for _, entry := range sensitivePaths {
			if entry.severity == "low" && !includeLow {
				continue
			}
			testURL := strings.TrimSuffix(base, "/") + entry.path
			key := testURL
			if _, dup := seen[key]; dup {
				continue
			}
			body, headers, code := httpFetchBody(requestCtx, client, testURL)
			if code != 200 {
				continue
			}

			// Descarta soft-404 elegante que retorna 200 com página de erro.
			if soft, _ := classifyBody(body, headers); soft {
				continue
			}

			// Descarta auth wall (login page servida no path sensível = WAF redirect).
			if isAuthWall("", body) {
				continue
			}

			// Descarta se o conteúdo é similar ao sibling inválido do mesmo host.
			// Isso captura CMS/frameworks que retornam 200 com template de "não encontrado".
			if hostIsWildcard {
				mainText := extractMainText(body)
				targetFP := simhash64(mainText)
				if prober.IsSimilarToInvalid(targetFP, testURL) {
					continue
				}
			}

			seen[key] = struct{}{}
			host := hostOf(testURL)
			// Confidence depende do tipo de arquivo: binários/configs = confirmed; HTML = high
			confidence := "confirmed"
			if strings.HasSuffix(strings.ToLower(entry.path), ".html") ||
				strings.HasSuffix(strings.ToLower(entry.path), "/") {
				confidence = "high"
			}
			remediation := fmt.Sprintf("Restrict access to %q or remove it from public exposure.", entry.path)
			findings = append(findings, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title: entry.title,
					Description: fmt.Sprintf(
						"%s is publicly accessible at %s (HTTP 200, %d bytes).",
						entry.title, testURL, len(body),
					),
					Severity:    entry.severity,
					Host:        host,
					Confidence:  confidence,
					Tags:        sensitiveTag(entry.path),
					Remediation: remediation,
				},
			})
		}
	}
	return findings
}

func (m *SensitiveModule) RetainOutputHistory() bool { return false }

// httpFetchBody faz GET e retorna (body, headers, statusCode).
// Usado pelos módulos que precisam validar o conteúdo, não só o status.
func httpFetchBody(ctx context.Context, client *http.Client, rawURL string) (string, http.Header, int) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", nil, 0
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return "", nil, 0
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 32*1024))
	return string(bodyBytes), resp.Header, resp.StatusCode
}

// httpStatusCode faz HEAD (fallback GET) e retorna o status code.
// Para validação de existência quando o conteúdo não importa (ex: sourcemaps, probes simples).
func httpStatusCode(ctx context.Context, client *http.Client, rawURL string) int {
	for _, method := range []string{http.MethodHead, http.MethodGet} {
		req, err := http.NewRequestWithContext(ctx, method, rawURL, nil)
		if err != nil {
			return 0
		}
		req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
		resp, err := client.Do(req)
		if err != nil {
			return 0
		}
		resp.Body.Close()
		if resp.StatusCode != 405 { // 405 = HEAD not allowed → tenta GET
			return resp.StatusCode
		}
	}
	return 0
}

func sensitiveTag(path string) []string {
	lower := strings.ToLower(path)
	switch {
	case strings.Contains(lower, "swagger") || strings.Contains(lower, "openapi") ||
		strings.Contains(lower, "api-docs") || strings.Contains(lower, "redoc"):
		return []string{"api-docs", "exposure", "information-disclosure"}
	case strings.Contains(lower, ".env") || strings.Contains(lower, "config"):
		return []string{"config", "secrets", "exposure"}
	case strings.Contains(lower, ".git") || strings.Contains(lower, ".svn"):
		return []string{"vcs", "source-code", "exposure"}
	case strings.Contains(lower, "actuator"):
		return []string{"spring", "actuator", "exposure"}
	case strings.Contains(lower, ".sql") || strings.Contains(lower, "backup"):
		return []string{"backup", "database", "exposure"}
	default:
		return []string{"exposure", "information-disclosure"}
	}
}
