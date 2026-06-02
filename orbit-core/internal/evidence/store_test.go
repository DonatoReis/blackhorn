package evidence

import (
	"archive/zip"
	"context"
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
