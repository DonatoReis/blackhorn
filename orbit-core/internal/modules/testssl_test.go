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

func TestTestsslArgsOmitInternalTimeoutsWhenUnsupported(t *testing.T) {
	args := testsslArgs(&ScanContext{RootDomain: "example.com"}, false, "example.com:443")
	for _, removed := range []string{"--connect-timeout", "--openssl-timeout"} {
		if containsArg(args, removed) {
			t.Fatalf("testssl args = %#v, should omit %s without timeout support", args, removed)
		}
	}
}

func TestTestsslArgsIncludeInternalTimeoutsWhenSupported(t *testing.T) {
	args := testsslArgs(&ScanContext{RootDomain: "example.com"}, true, "example.com:443")
	for _, required := range []string{"--connect-timeout", "10", "--openssl-timeout", "--jsonfile-pretty"} {
		if !containsArg(args, required) {
			t.Fatalf("testssl args = %#v, missing %s", args, required)
		}
	}
}
