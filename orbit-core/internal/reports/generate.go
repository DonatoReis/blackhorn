package reports

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/orbit-security/orbit-core/internal/db"
)

var ErrUnsupportedFormat = errors.New("unsupported report format")

type Branding struct {
	CompanyName  string
	AnalystName  string
	ReportFooter string
	PrimaryColor string
}

type reportData struct {
	GeneratedAt string
	ReportType  string
	Scan        *db.Scan
	Findings    []db.Finding
	Assets      []db.Asset
	Counts      map[string]int
	Brand       Branding
}

// Generate cria um relatório e registra no histórico.
func Generate(ctx context.Context, database *db.DB, dataDir, scanID, format, reportType string) (string, error) {
	return GenerateWithBranding(ctx, database, dataDir, scanID, format, reportType, Branding{
		CompanyName:  "BLACKHORN Security",
		ReportFooter: "Confidential — For authorized use only",
		PrimaryColor: "#00c8cc",
	})
}

// GenerateWithBranding cria um relatório com branding customizado.
func GenerateWithBranding(ctx context.Context, database *db.DB, dataDir, scanID, format, reportType string, brand Branding) (string, error) {
	data, err := loadReportData(ctx, database, scanID)
	if err != nil {
		return "", err
	}
	data.ReportType = reportType
	data.Brand = brand
	if data.Brand.CompanyName == "" {
		data.Brand.CompanyName = "BLACKHORN Security"
	}
	if data.Brand.PrimaryColor == "" {
		data.Brand.PrimaryColor = "#00c8cc"
	}

	format = strings.ToLower(strings.TrimSpace(format))
	if format == "" {
		format = "html"
	}
	if reportType == "" {
		reportType = "technical"
	}

	outDir := filepath.Join(dataDir, "reports")
	if err := os.MkdirAll(outDir, 0750); err != nil {
		return "", err
	}

	var path string
	switch format {
	case "html":
		path = filepath.Join(outDir, reportName(scanID, reportType, "html"))
		if reportType == "executive" {
			err = writeHTMLTemplate(path, data, executiveTemplate)
		} else {
			err = writeHTMLTemplate(path, data, technicalTemplate)
		}
	case "json":
		path = filepath.Join(outDir, reportName(scanID, reportType, "json"))
		err = writeJSONReport(path, data)
	case "markdown", "md":
		format = "markdown"
		path = filepath.Join(outDir, reportName(scanID, reportType, "md"))
		err = writeMarkdown(path, data)
	case "csv":
		path = filepath.Join(outDir, reportName(scanID, reportType, "csv"))
		err = writeCSV(path, data)
	case "sarif":
		path = filepath.Join(outDir, reportName(scanID, reportType, "sarif.json"))
		err = writeSARIF(path, data)
	case "pdf":
		// Gera HTML técnico primeiro, depois converte para PDF
		htmlPath := filepath.Join(outDir, reportName(scanID, "technical", "html"))
		if werr := writeHTMLTemplate(htmlPath, data, technicalTemplate); werr != nil {
			return "", werr
		}
		path, err = GeneratePDF(htmlPath)
	default:
		return "", fmt.Errorf("%w %q; supported formats: html, json, markdown, csv, sarif, pdf", ErrUnsupportedFormat, format)
	}

	if err != nil {
		return "", err
	}

	// Registra no histórico
	if fi, statErr := os.Stat(path); statErr == nil {
		_ = database.InsertReportHistory(ctx, scanID, format, reportType, path, fi.Size())
	}

	return path, nil
}

func writeMarkdown(path string, data *reportData) error {
	var b strings.Builder
	fmt.Fprintf(&b, "# BLACKHORN %s Report\n\n", strings.Title(data.ReportType))
	fmt.Fprintf(&b, "**Target:** %s\n\n", data.Scan.TargetValue)
	fmt.Fprintf(&b, "**Generated:** %s\n\n", data.GeneratedAt)
	fmt.Fprintf(&b, "**Profile:** %s\n\n", data.Scan.Profile)
	fmt.Fprintf(&b, "## Summary\n\n")
	fmt.Fprintf(&b, "- Assets: %d\n", len(data.Assets))
	fmt.Fprintf(&b, "- Findings: %d\n", len(data.Findings))
	fmt.Fprintf(&b, "- Critical: %d\n", data.Counts["critical"])
	fmt.Fprintf(&b, "- High: %d\n", data.Counts["high"])
	fmt.Fprintf(&b, "- Medium: %d\n", data.Counts["medium"])
	fmt.Fprintf(&b, "- Low: %d\n\n", data.Counts["low"])

	if len(data.Findings) == 0 {
		fmt.Fprintf(&b, "## Findings\n\nNo findings were recorded for this scan.\n")
		return os.WriteFile(path, []byte(b.String()), 0600)
	}

	fmt.Fprintf(&b, "## Findings\n\n")
	for i, f := range data.Findings {
		fmt.Fprintf(&b, "### %d. [%s] %s\n\n", i+1, strings.ToUpper(f.Severity), f.Title)
		fmt.Fprintf(&b, "- **Risk score:** %.2f\n", f.RiskScore)
		fmt.Fprintf(&b, "- **Asset:** %s\n", emptyDash(f.AssetValue))
		fmt.Fprintf(&b, "- **Module:** %s\n", emptyDash(f.ModuleID))
		fmt.Fprintf(&b, "- **Status:** %s\n", emptyDash(f.Status))
		fmt.Fprintf(&b, "- **Confidence:** %s\n\n", emptyDash(f.Confidence))
		fmt.Fprintf(&b, "%s\n\n", f.Description)
		if f.Remediation != nil && *f.Remediation != "" {
			fmt.Fprintf(&b, "**Remediation:** %s\n\n", *f.Remediation)
		}
	}
	return os.WriteFile(path, []byte(b.String()), 0600)
}

func emptyDash(value string) string {
	if strings.TrimSpace(value) == "" {
		return "-"
	}
	return value
}

func loadReportData(ctx context.Context, database *db.DB, scanID string) (*reportData, error) {
	scan, err := database.GetScan(ctx, scanID)
	if err != nil {
		return nil, err
	}
	findings, err := database.GetFindings(ctx, scanID)
	if err != nil {
		return nil, err
	}
	assets, err := database.GetAssets(ctx, scanID)
	if err != nil {
		return nil, err
	}
	counts := map[string]int{"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
	for _, f := range findings {
		counts[strings.ToLower(f.Severity)]++
	}
	return &reportData{
		GeneratedAt: time.Now().UTC().Format(time.RFC3339),
		Scan:        scan,
		Findings:    findings,
		Assets:      assets,
		Counts:      counts,
	}, nil
}

func writeJSONReport(path string, data *reportData) error {
	b, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0600)
}

func writeHTMLTemplate(path string, data *reportData, tmpl *template.Template) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	return tmpl.Execute(f, data)
}

// writeCSV exporta findings como CSV estruturado.
func writeCSV(path string, data *reportData) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer f.Close()

	w := csv.NewWriter(f)
	defer w.Flush()

	_ = w.Write([]string{"severity", "risk_score", "title", "asset", "module", "status", "confidence", "cve_ids", "description"})
	for _, fi := range data.Findings {
		_ = w.Write([]string{
			fi.Severity,
			fmt.Sprintf("%.2f", fi.RiskScore),
			fi.Title,
			fi.AssetValue,
			fi.ModuleID,
			fi.Status,
			fi.Confidence,
			fi.CveIDs,
			truncate(fi.Description, 300),
		})
	}
	return nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max-1] + "…"
}

func reportName(scanID, reportType, ext string) string {
	return fmt.Sprintf("scan-%s-%s-%s.%s", shortID(scanID), reportType, time.Now().UTC().Format("20060102T150405Z"), ext)
}

func shortID(id string) string {
	if len(id) <= 12 {
		return id
	}
	return id[:12]
}

var funcs = template.FuncMap{
	"upper": strings.ToUpper,
	"lower": strings.ToLower,
	"add":   func(a, b int) int { return a + b },
}

var technicalTemplate = template.Must(template.New("technical").Funcs(funcs).Parse(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>BLACKHORN Technical Report — {{ .Scan.TargetValue }}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#080b10;color:#e0e6f0;font:12px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;print-color-adjust:exact}
    .page{max-width:1040px;margin:0 auto;padding:48px 40px}
    /* TOC */
    nav{background:#0d1219;border:1px solid #1e2a38;border-radius:8px;padding:20px 24px;margin-bottom:40px}
    nav h3{font-size:9px;letter-spacing:.2em;color:#4a5568;text-transform:uppercase;margin-bottom:12px}
    nav a{display:block;color:#8b98a8;font-size:11px;text-decoration:none;padding:3px 0;border-left:2px solid transparent;padding-left:10px;margin-bottom:2px}
    nav a:hover{color:#00c8cc;border-color:#00c8cc}
    /* headers */
    header{border-bottom:1px solid #1e2a38;padding-bottom:28px;margin-bottom:36px;display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
    .brand{font-size:22px;font-weight:800;letter-spacing:-.01em;color:#e8edf2}
    .brand span{color:#00c8cc}
    .meta{font-size:10px;color:#6b7280;line-height:1.8;text-align:right}
    .meta code{color:#9ab;font-size:9px}
    h2{font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#00c8cc;margin:36px 0 14px;border-bottom:1px solid #1e2a38;padding-bottom:8px;display:flex;align-items:center;gap:8px}
    h2 .num{background:#00c8cc22;color:#00c8cc;border:1px solid #00c8cc44;border-radius:100px;padding:1px 8px;font-size:8px;letter-spacing:.1em}
    /* summary grid */
    .kpis{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-bottom:28px}
    .kpi{background:#0e1520;border:1px solid #1e2a38;border-radius:6px;padding:14px 10px;text-align:center}
    .kpi .n{font-size:22px;font-weight:700;line-height:1}
    .kpi .l{font-size:8px;letter-spacing:.14em;text-transform:uppercase;color:#6b7280;margin-top:5px}
    /* severity colors */
    .c{color:#ff3b30}.h{color:#ff9500}.m{color:#ffd60a}.l{color:#64d2ff}.i{color:#8b98a8}.t{color:#00c8cc}
    /* scope box */
    .scope{background:#0d1219;border:1px solid #1e2a38;border-radius:6px;padding:14px 18px;font-size:11px;color:#8b98a8;line-height:1.8;margin-bottom:8px}
    .scope strong{color:#e8edf2}
    /* methodology */
    .method-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px}
    .method-card{background:#0e1520;border:1px solid #1e2a38;border-radius:6px;padding:12px}
    .method-card h4{font-size:8px;letter-spacing:.14em;text-transform:uppercase;color:#00c8cc;margin-bottom:6px}
    .method-card ul{list-style:none;padding:0}
    .method-card li{font-size:10px;color:#8b98a8;padding:2px 0}
    .method-card li::before{content:"▸ ";color:#00c8cc44}
    /* tables */
    table{width:100%;border-collapse:collapse;font-size:10px;margin-bottom:8px}
    th,td{border-bottom:1px solid #131d28;padding:8px 10px;text-align:left;vertical-align:top}
    th{color:#6b7280;font-size:8px;text-transform:uppercase;letter-spacing:.12em;font-weight:500;background:#0d1219}
    tr:hover td{background:#0d1219}
    /* badges */
    .badge{display:inline-block;padding:2px 7px;border-radius:100px;font-size:7px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;border:1px solid}
    .bc{color:#ff3b30;border-color:rgba(255,59,48,.3);background:rgba(255,59,48,.08)}
    .bh{color:#ff9500;border-color:rgba(255,149,0,.3);background:rgba(255,149,0,.08)}
    .bm{color:#ffd60a;border-color:rgba(255,214,10,.3);background:rgba(255,214,10,.08)}
    .bl{color:#64d2ff;border-color:rgba(100,210,255,.3);background:rgba(100,210,255,.08)}
    .bi{color:#8b98a8;border-color:rgba(139,152,168,.3);background:rgba(139,152,168,.08)}
    code{color:#9ab;font-size:9px;word-break:break-all}
    .desc{color:#8b98a8;font-size:9px;margin-top:4px;line-height:1.5}
    .rem{background:#0a1018;border-left:3px solid #00c8cc44;padding:8px 12px;margin-top:6px;font-size:9px;color:#a8b4c0;line-height:1.6;border-radius:0 4px 4px 0}
    .note{color:#6b7280;font-size:9px;font-style:italic;margin-top:4px;border-left:2px solid #2a3a4a;padding-left:8px}
    /* risk bar */
    .rbar{width:48px;height:4px;background:#1e2a38;border-radius:2px;display:inline-block;vertical-align:middle;position:relative}
    .rbar-fill{height:100%;border-radius:2px;position:absolute;left:0;top:0}
    /* recommendations */
    .rec-item{background:#0e1520;border:1px solid #1e2a38;border-radius:6px;padding:14px;margin-bottom:8px;display:grid;grid-template-columns:auto 1fr;gap:14px;align-items:start}
    .rec-num{font-size:18px;font-weight:800;color:#1e2a38;line-height:1;min-width:32px}
    .rec-body h4{font-size:11px;font-weight:600;color:#e8edf2;margin-bottom:4px}
    .rec-body p{font-size:9px;color:#8b98a8;line-height:1.6}
    footer{border-top:1px solid #1e2a38;margin-top:48px;padding-top:16px;color:#2e3d4f;font-size:9px;display:flex;justify-content:space-between}
    @media print{body{background:#fff;color:#000}.page{padding:20px}.kpi,.method-card,.scope{border-color:#ccc;background:#f8f8f8}}
  </style>
</head>
<body>
<div class="page">
  <header>
    <div>
      <div class="brand">{{ .Brand.CompanyName }}</div>
      <div style="font-size:11px;color:#6b7280;margin-top:4px;letter-spacing:.06em;text-transform:uppercase">Technical Security Assessment Report{{ if .Brand.AnalystName }} · {{ .Brand.AnalystName }}{{ end }}</div>
    </div>
    <div class="meta">
      <strong style="color:#e8edf2">{{ .Scan.TargetValue }}</strong><br>
      Profile: {{ .Scan.Profile }} · Status: {{ .Scan.Status }}<br>
      Generated: {{ .GeneratedAt }}<br>
      Scan ID: <code>{{ .Scan.ID }}</code>
    </div>
  </header>

  <nav>
    <h3>Table of Contents</h3>
    <a href="#summary">1. Executive Summary</a>
    <a href="#scope">2. Scope &amp; Methodology</a>
    <a href="#findings">3. Findings ({{ len .Findings }})</a>
    <a href="#assets">4. Assets Discovered ({{ len .Assets }})</a>
    <a href="#recommendations">5. Recommendations</a>
  </nav>

  <h2 id="summary">Executive Summary <span class="num">01</span></h2>
  <div class="kpis">
    <div class="kpi"><div class="n t">{{ len .Assets }}</div><div class="l">Assets</div></div>
    <div class="kpi"><div class="n">{{ len .Findings }}</div><div class="l">Findings</div></div>
    <div class="kpi"><div class="n c">{{ index .Counts "critical" }}</div><div class="l">Critical</div></div>
    <div class="kpi"><div class="n h">{{ index .Counts "high" }}</div><div class="l">High</div></div>
    <div class="kpi"><div class="n m">{{ index .Counts "medium" }}</div><div class="l">Medium</div></div>
    <div class="kpi"><div class="n l">{{ index .Counts "low" }}</div><div class="l">Low</div></div>
    <div class="kpi"><div class="n i">{{ index .Counts "info" }}</div><div class="l">Info</div></div>
  </div>

  <h2 id="scope">Scope &amp; Methodology <span class="num">02</span></h2>
  <div class="scope">
    <strong>Target:</strong> {{ .Scan.TargetValue }}<br>
    <strong>Assessment Profile:</strong> {{ .Scan.Profile }}<br>
    <strong>Assessment Period:</strong> {{ .GeneratedAt }}<br>
    <strong>Scan ID:</strong> <code>{{ .Scan.ID }}</code>
  </div>
  <div class="method-grid">
    <div class="method-card"><h4>Reconnaissance</h4><ul>
      <li>Subdomain enumeration</li><li>DNS resolution</li><li>WHOIS lookup</li><li>Certificate transparency</li>
    </ul></div>
    <div class="method-card"><h4>Active Probing</h4><ul>
      <li>Port scanning (safe)</li><li>HTTP probing</li><li>Technology detection</li><li>TLS/SSL audit</li>
    </ul></div>
    <div class="method-card"><h4>Vulnerability Detection</h4><ul>
      <li>Template-based scanning</li><li>XSS detection</li><li>CORS misconfiguration</li><li>Secret detection</li>
    </ul></div>
  </div>

  <h2 id="findings">Findings <span class="num">03</span></h2>
  <table>
    <thead><tr><th>Sev</th><th>Risk</th><th>Title &amp; Details</th><th>Asset</th><th>Module</th><th>Status</th><th>Ev.</th></tr></thead>
    <tbody>
    {{ range .Findings }}
    <tr>
      <td>{{ if eq (lower .Severity) "critical" }}<span class="badge bc">CRIT</span>
        {{ else if eq (lower .Severity) "high" }}<span class="badge bh">HIGH</span>
        {{ else if eq (lower .Severity) "medium" }}<span class="badge bm">MED</span>
        {{ else if eq (lower .Severity) "low" }}<span class="badge bl">LOW</span>
        {{ else }}<span class="badge bi">INFO</span>{{ end }}
      </td>
      <td style="white-space:nowrap">
        {{ printf "%.1f" .RiskScore }}<br>
        <div class="rbar"><div class="rbar-fill" style="width:{{ printf "%.0f" .RiskScore }}%;background:{{ if eq (lower .Severity) "critical" }}#ff3b30{{ else if eq (lower .Severity) "high" }}#ff9500{{ else if eq (lower .Severity) "medium" }}#ffd60a{{ else }}#64d2ff{{ end }}"></div></div>
      </td>
      <td>
        <strong style="font-size:11px">{{ .Title }}</strong>
        <div class="desc">{{ .Description }}</div>
        {{ if .Remediation }}<div class="rem">{{ .Remediation }}</div>{{ end }}
        {{ if .Notes }}<div class="note">Analyst: {{ .Notes }}</div>{{ end }}
        {{ if .StatusReason }}<div class="note">Reason: {{ .StatusReason }}</div>{{ end }}
      </td>
      <td><code>{{ .AssetValue }}</code></td>
      <td><code style="color:#6b7280">{{ .ModuleID }}</code></td>
      <td>{{ .Status }}</td>
      <td style="text-align:center">{{ .EvidenceCount }}</td>
    </tr>
    {{ else }}
    <tr><td colspan="7" style="color:#6b7280;text-align:center;padding:24px">No findings recorded.</td></tr>
    {{ end }}
    </tbody>
  </table>

  <h2 id="assets">Assets Discovered <span class="num">04</span></h2>
  <table>
    <thead><tr><th>Type</th><th>Value</th><th>In Scope</th><th>Criticality</th><th>First Seen</th></tr></thead>
    <tbody>
    {{ range .Assets }}
    <tr>
      <td><span class="badge bi">{{ upper .Type }}</span></td>
      <td><code>{{ .Value }}</code></td>
      <td style="text-align:center">{{ if .InScope }}✓{{ else }}–{{ end }}</td>
      <td>{{ printf "%.1f" .Criticality }}</td>
      <td style="color:#6b7280">{{ .FirstSeen.Format "2006-01-02 15:04" }}</td>
    </tr>
    {{ else }}
    <tr><td colspan="5" style="color:#6b7280;text-align:center;padding:24px">No assets recorded.</td></tr>
    {{ end }}
    </tbody>
  </table>

  <h2 id="recommendations">Recommendations <span class="num">05</span></h2>
  {{ $i := 1 }}{{ range .Findings }}{{ if or (eq (lower .Severity) "critical") (eq (lower .Severity) "high") }}
  <div class="rec-item">
    <div class="rec-num">{{ $i }}</div>
    <div class="rec-body">
      <h4>{{ .Title }} <span class="badge {{ if eq (lower .Severity) "critical" }}bc{{ else }}bh{{ end }}">{{ upper .Severity }}</span></h4>
      <p>{{ if .Remediation }}{{ .Remediation }}{{ else }}Review and remediate this {{ .Severity }}-severity finding on {{ .AssetValue }}.{{ end }}</p>
    </div>
  </div>{{ $i = add $i 1 }}{{ end }}{{ end }}
  {{ if eq (add (index .Counts "critical") (index .Counts "high")) 0 }}
  <div class="scope" style="color:#00c8cc44">No critical or high severity findings requiring immediate action.</div>
  {{ end }}

  <footer>
    <span>{{ .Brand.CompanyName }}{{ if .Brand.ReportFooter }} — {{ .Brand.ReportFooter }}{{ end }}</span>
    <span>{{ .GeneratedAt }}</span>
  </footer>
</div>
</body>
</html>`))

var executiveTemplate = template.Must(template.New("executive").Funcs(funcs).Parse(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>BLACKHORN Executive Report — {{ .Scan.TargetValue }}</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;padding:0;background:#fff;color:#1a202c;font:14px/1.7 -apple-system,BlinkMacSystemFont,"Inter",sans-serif}
    .page{max-width:860px;margin:0 auto;padding:56px 48px}
    header{border-bottom:3px solid #0d2137;padding-bottom:32px;margin-bottom:40px}
    header h1{margin:0;font-size:30px;font-weight:800;color:#0d2137;letter-spacing:-.01em}
    header .sub{margin-top:6px;color:#4a5568;font-size:13px}
    h2{font-size:18px;font-weight:700;color:#0d2137;margin:36px 0 12px;border-left:4px solid #0d2137;padding-left:12px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:28px}
    .card{border:1px solid #e2e8f0;border-radius:8px;padding:18px;text-align:center}
    .card .num{font-size:28px;font-weight:800;line-height:1}
    .card .lbl{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#718096;margin-top:6px}
    .rc{color:#e53e3e}.rh{color:#dd6b20}.rm{color:#d69e2e}.rl{color:#3182ce}
    table{width:100%;border-collapse:collapse;font-size:12px}
    th,td{border-bottom:1px solid #e2e8f0;padding:10px 12px;text-align:left;vertical-align:top}
    th{background:#f7fafc;color:#4a5568;font-size:10px;text-transform:uppercase;letter-spacing:.1em}
    .badge{display:inline-block;padding:3px 10px;border-radius:100px;font-size:9px;letter-spacing:.1em;text-transform:uppercase;font-weight:700}
    .bc{background:#fff5f5;color:#c53030;border:1px solid #feb2b2}
    .bh{background:#fffaf0;color:#c05621;border:1px solid #fbd38d}
    .bm{background:#fffff0;color:#b7791f;border:1px solid #faf089}
    .bl{background:#ebf8ff;color:#2b6cb0;border:1px solid #bee3f8}
    .bi{background:#f7fafc;color:#718096;border:1px solid #e2e8f0}
    .rec{background:#f0fff4;border:1px solid #c6f6d5;border-radius:6px;padding:10px 14px;margin-top:8px;font-size:11px;color:#276749;line-height:1.6}
    footer{border-top:1px solid #e2e8f0;margin-top:56px;padding-top:20px;color:#a0aec0;font-size:10px;text-align:center}
  </style>
</head>
<body>
<div class="page">
  <header>
    <h1>Security Assessment — Executive Report</h1>
    <div class="sub">
      Target: <strong>{{ .Scan.TargetValue }}</strong> &nbsp;|&nbsp;
      Profile: {{ .Scan.Profile }} &nbsp;|&nbsp;
      Generated: {{ .GeneratedAt }}
    </div>
  </header>

  <h2>Risk Overview</h2>
  <div class="grid">
    <div class="card"><div class="num rc">{{ index .Counts "critical" }}</div><div class="lbl">Critical</div></div>
    <div class="card"><div class="num rh">{{ index .Counts "high" }}</div><div class="lbl">High</div></div>
    <div class="card"><div class="num rm">{{ index .Counts "medium" }}</div><div class="lbl">Medium</div></div>
    <div class="card"><div class="num rl">{{ index .Counts "low" }}</div><div class="lbl">Low</div></div>
  </div>

  <h2>Key Findings</h2>
  <table>
    <thead><tr><th>Severity</th><th>Finding</th><th>Asset</th><th>Recommendation</th></tr></thead>
    <tbody>
    {{ range .Findings }}{{ if or (eq (lower .Severity) "critical") (eq (lower .Severity) "high") }}
    <tr>
      <td>
        {{ if eq (lower .Severity) "critical" }}<span class="badge bc">CRITICAL</span>
        {{ else }}<span class="badge bh">HIGH</span>{{ end }}
      </td>
      <td><strong>{{ .Title }}</strong></td>
      <td>{{ .AssetValue }}</td>
      <td>{{ if .Remediation }}<div class="rec">{{ .Remediation }}</div>{{ else }}<span style="color:#a0aec0">Review required</span>{{ end }}</td>
    </tr>
    {{ end }}{{ end }}
    {{ if eq (add (index .Counts "critical") (index .Counts "high")) 0 }}
    <tr><td colspan="4" style="color:#718096;text-align:center;padding:24px">No critical or high findings.</td></tr>
    {{ end }}
    </tbody>
  </table>

  <h2>Attack Surface Summary</h2>
  <p style="color:#4a5568">
    {{ len .Assets }} assets discovered across the target scope,
    including {{ index .Counts "critical" }} critical and {{ index .Counts "high" }} high risk findings
    requiring immediate attention.
  </p>

  <footer>BLACKHORN Security Platform — Confidential Executive Report — {{ .GeneratedAt }}</footer>
</div>
</body>
</html>`))
