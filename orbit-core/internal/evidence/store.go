package evidence

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/modules"
	"github.com/orbit-security/orbit-core/internal/privacy"
)

type storedFile struct {
	Type    string
	Name    string
	Content []byte
}

type exportManifestEvidence struct {
	ID          string  `json:"id"`
	Type        string  `json:"type"`
	ArchivePath string  `json:"archive_path"`
	HashSHA256  string  `json:"hash_sha256"`
	SizeBytes   int64   `json:"size_bytes"`
	Preview     string  `json:"preview"`
	Entropy     float64 `json:"entropy"`
	CollectedAt string  `json:"collected_at"`
}

const maxEvidenceTextBytes = 256 * 1024

func StoreFinding(ctx context.Context, database *db.DB, dataDir string, finding *db.Finding, raw *modules.RawFinding) (int, error) {
	files, err := findingEvidenceFiles(finding, raw)
	if err != nil {
		return 0, err
	}
	baseDir := filepath.Join(dataDir, "scans", finding.ScanID, "evidence", finding.ID)
	if err := os.MkdirAll(baseDir, 0750); err != nil {
		return 0, err
	}

	count := 0
	for _, file := range files {
		path := filepath.Join(baseDir, file.Name)
		if err := os.WriteFile(path, file.Content, 0600); err != nil {
			return count, err
		}
		sum := sha256.Sum256(file.Content)
		_, err := database.InsertEvidence(ctx, finding.ID, file.Type, path, hex.EncodeToString(sum[:]), int64(len(file.Content)), preview(file.Content), entropy(file.Content))
		if err != nil {
			return count, err
		}
		count++
	}
	return count, nil
}

func ExportFindingZIP(ctx context.Context, database *db.DB, dataDir, findingID string) (string, error) {
	evs, err := database.GetFindingEvidence(ctx, findingID)
	if err != nil {
		return "", err
	}
	if len(evs) == 0 {
		return "", fmt.Errorf("no evidence found for finding %s", findingID)
	}

	exportDir := filepath.Join(dataDir, "exports")
	if err := os.MkdirAll(exportDir, 0750); err != nil {
		return "", err
	}
	zipPath := filepath.Join(exportDir, fmt.Sprintf("evidence-%s-%s.zip", shortID(findingID), time.Now().UTC().Format("20060102T150405Z")))
	out, err := os.Create(zipPath)
	if err != nil {
		return "", err
	}
	defer out.Close()

	zw := zip.NewWriter(out)
	defer zw.Close()

	usedNames := map[string]int{}
	manifestEvidence := make([]exportManifestEvidence, 0, len(evs))
	for _, ev := range evs {
		archivePath, err := addEvidenceFile(zw, ev, usedNames)
		if err != nil {
			return "", err
		}
		manifestEvidence = append(manifestEvidence, exportManifestEntry(ev, archivePath))
	}

	manifest, _ := json.MarshalIndent(map[string]any{
		"finding_id":  findingID,
		"exported_at": time.Now().UTC().Format(time.RFC3339),
		"evidence":    manifestEvidence,
	}, "", "  ")
	w, err := zw.Create("manifest.json")
	if err != nil {
		return "", err
	}
	if _, err := w.Write(manifest); err != nil {
		return "", err
	}

	return zipPath, nil
}

func findingEvidenceFiles(finding *db.Finding, raw *modules.RawFinding) ([]storedFile, error) {
	metadata, err := json.MarshalIndent(map[string]any{
		"finding": finding,
		"raw": map[string]any{
			"title":       finding.Title,
			"host":        raw.Host,
			"template_id": raw.TemplateID,
			"cve_ids":     raw.CveIDs,
			"cwe_ids":     raw.CweIDs,
			"references":  raw.References,
			"tags":        raw.Tags,
			"matched":     raw.Matched,
		},
	}, "", "  ")
	if err != nil {
		return nil, err
	}

	files := []storedFile{{Type: "metadata", Name: "finding.json", Content: metadata}}
	if content := boundedEvidenceText(raw.Request); len(content) > 0 {
		files = append(files, storedFile{Type: "request", Name: "request.txt", Content: content})
	}
	if content := boundedEvidenceText(raw.Response); len(content) > 0 {
		files = append(files, storedFile{Type: "response", Name: "response.txt", Content: content})
	}
	if content := boundedEvidenceText(raw.Matched); len(content) > 0 {
		files = append(files, storedFile{Type: "matched", Name: "matched.txt", Content: content})
	}
	return files, nil
}

func boundedEvidenceText(value string) []byte {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	content := []byte(value)
	if len(content) <= maxEvidenceTextBytes {
		return content
	}
	trailer := []byte(fmt.Sprintf(
		"\n\n[BLACKHORN evidence truncated: original=%d bytes stored=%d bytes]\n",
		len(content),
		maxEvidenceTextBytes,
	))
	bounded := make([]byte, 0, maxEvidenceTextBytes+len(trailer))
	bounded = append(bounded, content[:maxEvidenceTextBytes]...)
	bounded = append(bounded, trailer...)
	return bounded
}

func exportManifestEntry(ev db.Evidence, archivePath string) exportManifestEvidence {
	return exportManifestEvidence{
		ID:          ev.ID,
		Type:        ev.Type,
		ArchivePath: archivePath,
		HashSHA256:  ev.HashSHA256,
		SizeBytes:   ev.SizeBytes,
		Preview:     privacy.SanitizeText(ev.Preview),
		Entropy:     ev.Entropy,
		CollectedAt: ev.CollectedAt.Format(time.RFC3339),
	}
}

func addEvidenceFile(zw *zip.Writer, ev db.Evidence, usedNames map[string]int) (string, error) {
	in, err := os.Open(ev.FilePath)
	if err != nil {
		return "", err
	}
	defer in.Close()

	name := uniqueName(path.Join(ev.Type, filepath.Base(ev.FilePath)), usedNames)
	w, err := zw.Create(name)
	if err != nil {
		return "", err
	}
	if _, err = io.Copy(w, in); err != nil {
		return "", err
	}
	return name, nil
}

func uniqueName(name string, used map[string]int) string {
	count := used[name]
	used[name] = count + 1
	if count == 0 {
		return name
	}
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	return fmt.Sprintf("%s-%d%s", base, count+1, ext)
}

func preview(content []byte) string {
	text := strings.TrimSpace(string(content))
	if len(text) > 500 {
		text = text[:500]
	}
	return privacy.SanitizeText(text)
}

func entropy(content []byte) float64 {
	if len(content) == 0 {
		return 0
	}
	var counts [256]int
	for _, b := range content {
		counts[b]++
	}
	total := float64(len(content))
	var score float64
	for _, count := range counts {
		if count == 0 {
			continue
		}
		p := float64(count) / total
		score -= p * math.Log2(p)
	}
	return math.Round(score*100) / 100
}

func shortID(id string) string {
	if len(id) <= 12 {
		return id
	}
	return id[:12]
}
