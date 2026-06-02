package reports

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

// ExportPDF tenta gerar um PDF a partir do HTML técnico usando wkhtmltopdf ou weasyprint.
// Retorna caminho do PDF gerado, ou erro se nenhuma ferramenta estiver disponível.
func ExportPDF(htmlPath, outDir string) (string, error) {
	pdfPath := htmlPath[:len(htmlPath)-len(filepath.Ext(htmlPath))] + ".pdf"

	// Tenta wkhtmltopdf primeiro
	if wk, err := exec.LookPath("wkhtmltopdf"); err == nil {
		cmd := exec.Command(wk,
			"--quiet",
			"--page-size", "A4",
			"--margin-top", "15mm",
			"--margin-bottom", "15mm",
			"--margin-left", "15mm",
			"--margin-right", "15mm",
			"--encoding", "UTF-8",
			"file://"+htmlPath,
			pdfPath,
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			return "", fmt.Errorf("wkhtmltopdf: %w — %s", err, string(out))
		}
		return pdfPath, nil
	}

	// Tenta weasyprint
	if wp, err := exec.LookPath("weasyprint"); err == nil {
		cmd := exec.Command(wp, htmlPath, pdfPath)
		if out, err := cmd.CombinedOutput(); err != nil {
			return "", fmt.Errorf("weasyprint: %w — %s", err, string(out))
		}
		return pdfPath, nil
	}

	// Tenta chromium/chrome headless
	for _, chrome := range []string{"chromium", "chromium-browser", "google-chrome", "google-chrome-stable"} {
		if ch, err := exec.LookPath(chrome); err == nil {
			cmd := exec.Command(ch,
				"--headless", "--disable-gpu", "--no-sandbox",
				"--print-to-pdf="+pdfPath,
				"file://"+htmlPath,
			)
			if out, err := cmd.CombinedOutput(); err == nil {
				if _, statErr := os.Stat(pdfPath); statErr == nil {
					return pdfPath, nil
				}
				_ = out
			}
		}
	}

	return "", fmt.Errorf("PDF export requires wkhtmltopdf, weasyprint, or chromium — none found in PATH")
}

// GeneratePDF gera HTML técnico e depois converte para PDF.
func GeneratePDF(htmlPath string) (string, error) {
	outDir := filepath.Dir(htmlPath)
	return ExportPDF(htmlPath, outDir)
}
