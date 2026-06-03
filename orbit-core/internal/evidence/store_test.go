package evidence

import (
	"archive/zip"
	"context"
	"strings"
	"testing"

	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/modules"
)

func TestStoreFindingAndExportZIP(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	finding := &db.Finding{
		ID:          "finding-1",
		ScanID:      "scan-1",
		Type:        "vulnerability",
		Title:       "Test finding",
		Description: "Evidence test",
		Severity:    "high",
		Confidence:  "high",
		Status:      "open",
		ModuleID:    "web.nuclei",
	}
	raw := &modules.RawFinding{
		Host:       "https://example.com",
		TemplateID: "test-template",
		Request:    "GET / HTTP/1.1\r\nHost: example.com\r\n",
		Response:   "HTTP/1.1 200 OK\r\n\r\nbody",
		Matched:    "https://example.com/",
	}

	count, err := StoreFinding(context.Background(), database, dataDir, finding, raw)
	if err != nil {
		t.Fatal(err)
	}
	if count != 4 {
		t.Fatalf("evidence count = %d, want 4", count)
	}

	evs, err := database.GetFindingEvidence(context.Background(), finding.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(evs) != 4 {
		t.Fatalf("stored evidence = %d, want 4", len(evs))
	}
	for _, ev := range evs {
		if ev.Entropy <= 0 {
			t.Fatalf("evidence %s entropy = %.2f, want positive", ev.Type, ev.Entropy)
		}
	}

	zipPath, err := ExportFindingZIP(context.Background(), database, dataDir, finding.ID)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()

	names := map[string]bool{}
	for _, f := range zr.File {
		names[f.Name] = true
	}
	for _, name := range []string{"metadata/finding.json", "request/request.txt", "response/response.txt", "matched/matched.txt", "manifest.json"} {
		if !names[name] {
			t.Fatalf("zip missing %s; names=%v", name, names)
		}
	}
}

func TestEntropyRanksDenseContentAboveRepetitiveText(t *testing.T) {
	repetitive := entropy([]byte(strings.Repeat("A", 128)))
	dense := entropy([]byte("0123456789abcdef!@#$%^&*()[]{}<>?/|\\~+-_=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"))
	if repetitive != 0 {
		t.Fatalf("repetitive entropy = %.2f, want 0", repetitive)
	}
	if dense <= repetitive {
		t.Fatalf("dense entropy = %.2f, want above repetitive %.2f", dense, repetitive)
	}
	if dense > 8 {
		t.Fatalf("dense entropy = %.2f, want <= 8 bits/byte", dense)
	}
}

func TestFindingEvidenceFilesTruncatesOversizedText(t *testing.T) {
	finding := &db.Finding{
		ID:          "finding-oversized",
		ScanID:      "scan-oversized",
		Type:        "vulnerability",
		Title:       "Oversized finding",
		Description: "Evidence limit test",
		Severity:    "high",
		Confidence:  "high",
		Status:      "open",
		ModuleID:    "web.nuclei",
	}
	raw := &modules.RawFinding{
		Host:     "https://example.com",
		Response: strings.Repeat("A", maxEvidenceTextBytes+4096),
	}

	files, err := findingEvidenceFiles(finding, raw)
	if err != nil {
		t.Fatal(err)
	}
	var response []byte
	for _, file := range files {
		if file.Type == "response" {
			response = file.Content
		}
	}
	if len(response) == 0 {
		t.Fatal("response evidence was not stored")
	}
	if len(response) >= maxEvidenceTextBytes+1024 {
		t.Fatalf("response evidence size = %d, expected bounded near %d", len(response), maxEvidenceTextBytes)
	}
	if !strings.Contains(string(response), "BLACKHORN evidence truncated") {
		t.Fatal("truncated evidence missing marker")
	}
}
