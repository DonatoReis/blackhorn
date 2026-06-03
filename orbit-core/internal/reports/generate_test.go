package reports

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/orbit-security/orbit-core/internal/db"
)

func TestGenerateHTMLReport(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	project, err := database.CreateProject(context.Background(), "Default", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	target, err := database.CreateTarget(context.Background(), project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatal(err)
	}
	scan, err := database.CreateScan(context.Background(), target.ID, "standard", "{}")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := database.UpsertAsset(context.Background(), scan.ID, "url", "https://example.com", "url:example", nil, true); err != nil {
		t.Fatal(err)
	}
	if err := database.InsertFinding(context.Background(), &db.Finding{
		ID:          "finding-1",
		ScanID:      scan.ID,
		Type:        "vulnerability",
		Title:       "Example finding",
		Description: "Report test",
		Severity:    "high",
		RiskScore:   80,
		Confidence:  "high",
		CveIDs:      "[]",
		CweIDs:      "[]",
		References:  "[]",
		Tags:        "[]",
		ModuleID:    "web.nuclei",
		Status:      "open",
	}); err != nil {
		t.Fatal(err)
	}

	path, err := Generate(context.Background(), database, dataDir, scan.ID, "html", "technical")
	if err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	html := string(content)
	for _, want := range []string{"BLACKHORN", "example.com", "Example finding"} {
		if !strings.Contains(html, want) {
			t.Fatalf("report missing %q", want)
		}
	}
}

func TestGenerateExecutiveReport(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	project, err := database.CreateProject(context.Background(), "Default", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	target, err := database.CreateTarget(context.Background(), project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatal(err)
	}
	scan, err := database.CreateScan(context.Background(), target.ID, "standard", "{}")
	if err != nil {
		t.Fatal(err)
	}

	path, err := Generate(context.Background(), database, dataDir, scan.ID, "html", "executive")
	if err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(content), "Executive Report") {
		t.Fatal("executive report missing expected header")
	}
}

func TestGenerateCSVReport(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	project, _ := database.CreateProject(context.Background(), "Default", nil, nil)
	target, _ := database.CreateTarget(context.Background(), project.ID, "example.com", "domain", "example.com", nil)
	scan, _ := database.CreateScan(context.Background(), target.ID, "standard", "{}")
	_ = database.InsertFinding(context.Background(), &db.Finding{
		ID: "f2", ScanID: scan.ID, Type: "vulnerability",
		Title: "CSV Test", Description: "desc", Severity: "medium",
		CveIDs: "[]", CweIDs: "[]", References: "[]", Tags: "[]",
		ModuleID: "web.nuclei", Status: "open", Confidence: "high",
	})

	path, err := Generate(context.Background(), database, dataDir, scan.ID, "csv", "technical")
	if err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(content), "CSV Test") {
		t.Fatal("csv report missing finding title")
	}
}

func TestGenerateMarkdownReport(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	project, _ := database.CreateProject(context.Background(), "Default", nil, nil)
	target, _ := database.CreateTarget(context.Background(), project.ID, "example.com", "domain", "example.com", nil)
	scan, _ := database.CreateScan(context.Background(), target.ID, "standard", "{}")
	_ = database.InsertFinding(context.Background(), &db.Finding{
		ID: "f-md", ScanID: scan.ID, Type: "vulnerability",
		Title: "Markdown Test", Description: "markdown body", Severity: "high",
		RiskScore: 8.2, CveIDs: "[]", CweIDs: "[]", References: "[]", Tags: "[]",
		ModuleID: "web.nuclei", Status: "open", Confidence: "high",
	})

	path, err := Generate(context.Background(), database, dataDir, scan.ID, "markdown", "technical")
	if err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	md := string(content)
	for _, want := range []string{"# BLACKHORN Technical Report", "Markdown Test", "**Risk score:**"} {
		if !strings.Contains(md, want) {
			t.Fatalf("markdown report missing %q", want)
		}
	}
}

func TestGenerateUnsupportedFormat(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	project, err := database.CreateProject(context.Background(), "Default", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	target, err := database.CreateTarget(context.Background(), project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatal(err)
	}
	scan, err := database.CreateScan(context.Background(), target.ID, "standard", "{}")
	if err != nil {
		t.Fatal(err)
	}

	// PDF tenta wkhtmltopdf/weasyprint — em ambiente de teste apenas verifica que não é ErrUnsupportedFormat
	_, err = Generate(context.Background(), database, dataDir, scan.ID, "xlsx", "technical")
	if !errors.Is(err, ErrUnsupportedFormat) {
		t.Fatalf("expected ErrUnsupportedFormat for xlsx, got %v", err)
	}
}
