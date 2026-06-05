package evidence

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"strings"
	"testing"

	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/privacy"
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

	manifestRaw := readZipEntry(t, zr, "manifest.json")
	manifestText := string(manifestRaw)
	if strings.Contains(manifestText, "file_path") || strings.Contains(manifestText, dataDir) {
		t.Fatalf("manifest leaked local path metadata: %s", manifestText)
	}
	var manifest struct {
		FindingID string `json:"finding_id"`
		Evidence  []struct {
			ArchivePath string `json:"archive_path"`
			HashSHA256  string `json:"hash_sha256"`
			Preview     string `json:"preview"`
		} `json:"evidence"`
	}
	if err := json.Unmarshal(manifestRaw, &manifest); err != nil {
		t.Fatalf("decode manifest: %v", err)
	}
	if manifest.FindingID != finding.ID {
		t.Fatalf("manifest finding_id = %q, want %q", manifest.FindingID, finding.ID)
	}
	if len(manifest.Evidence) != len(evs) {
		t.Fatalf("manifest evidence = %d, want %d", len(manifest.Evidence), len(evs))
	}
	for _, item := range manifest.Evidence {
		if item.ArchivePath == "" || !names[item.ArchivePath] {
			t.Fatalf("manifest archive_path %q is not present in zip names=%v", item.ArchivePath, names)
		}
		if item.HashSHA256 == "" {
			t.Fatalf("manifest item missing hash: %+v", item)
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

func TestEvidencePreviewRedactsSensitiveValuesAndPreservesRawHash(t *testing.T) {
	dataDir := t.TempDir()
	database, err := db.Open(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	finding := &db.Finding{
		ID:          "finding-secret-preview",
		ScanID:      "scan-secret-preview",
		Type:        "vulnerability",
		Title:       "Secret preview finding",
		Description: "Evidence preview redaction test",
		Severity:    "high",
		Confidence:  "high",
		Status:      "open",
		ModuleID:    "web.nuclei",
	}
	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	response := "HTTP/1.1 200 OK\r\nAuthorization: Bearer " + bearer +
		"\r\nLocation: https://user:" + "pass@example.test/?api_" + "key=value\r\n\r\n" + githubLike
	raw := &modules.RawFinding{
		Host:     "https://example.com",
		Response: response,
	}

	count, err := StoreFinding(context.Background(), database, dataDir, finding, raw)
	if err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("evidence count = %d, want 2", count)
	}

	evs, err := database.GetFindingEvidence(context.Background(), finding.ID)
	if err != nil {
		t.Fatal(err)
	}
	var responseEvidence *db.Evidence
	for i := range evs {
		if evs[i].Type == "response" {
			responseEvidence = &evs[i]
			break
		}
	}
	if responseEvidence == nil {
		t.Fatalf("response evidence not found: %+v", evs)
	}

	for _, leaked := range []string{bearer, githubLike, "api_key=value", "pass@"} {
		if strings.Contains(responseEvidence.Preview, leaked) {
			t.Fatalf("preview leaked %q in %q", leaked, responseEvidence.Preview)
		}
	}
	if !strings.Contains(responseEvidence.Preview, privacy.Redacted) {
		t.Fatalf("preview = %q, want redaction marker", responseEvidence.Preview)
	}

	stored, err := os.ReadFile(responseEvidence.FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(stored), bearer) || !strings.Contains(string(stored), githubLike) {
		t.Fatalf("raw evidence should preserve original content, got %q", string(stored))
	}
	sum := sha256.Sum256(stored)
	if got := hex.EncodeToString(sum[:]); got != responseEvidence.HashSHA256 {
		t.Fatalf("hash = %s, want %s", responseEvidence.HashSHA256, got)
	}

	if _, err := database.ExecContext(context.Background(), `UPDATE evidences SET preview = ? WHERE id = ?`, response, responseEvidence.ID); err != nil {
		t.Fatalf("seed legacy raw preview: %v", err)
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
	manifestText := string(readZipEntry(t, zr, "manifest.json"))
	for _, leaked := range []string{bearer, githubLike, "api_key=value", "pass@", dataDir, "file_path"} {
		if strings.Contains(manifestText, leaked) {
			t.Fatalf("export manifest leaked %q in %s", leaked, manifestText)
		}
	}
	if !strings.Contains(manifestText, privacy.Redacted) {
		t.Fatalf("export manifest = %s, want redaction marker", manifestText)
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

func readZipEntry(t *testing.T, zr *zip.ReadCloser, name string) []byte {
	t.Helper()
	for _, file := range zr.File {
		if file.Name != name {
			continue
		}
		reader, err := file.Open()
		if err != nil {
			t.Fatalf("open zip entry %s: %v", name, err)
		}
		defer reader.Close()
		content, err := io.ReadAll(reader)
		if err != nil {
			t.Fatalf("read zip entry %s: %v", name, err)
		}
		return content
	}
	t.Fatalf("zip entry %s not found", name)
	return nil
}
