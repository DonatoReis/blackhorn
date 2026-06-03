package modules

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestReadTestsslResultAllowsBoundedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "result.json")
	want := []byte(`[{"id":"tls1","severity":"LOW","finding":"weak tls"}]`)
	if err := os.WriteFile(path, want, 0600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}

	got, err := readTestsslResult(path)
	if err != nil {
		t.Fatalf("readTestsslResult error: %v", err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("readTestsslResult = %q, want %q", got, want)
	}
}

func TestReadTestsslResultRejectsOversizedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "result.json")
	content := bytes.Repeat([]byte("x"), maxTestsslResultBytes+1)
	if err := os.WriteFile(path, content, 0600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}

	if _, err := readTestsslResult(path); err == nil {
		t.Fatal("readTestsslResult accepted oversized result")
	}
}
