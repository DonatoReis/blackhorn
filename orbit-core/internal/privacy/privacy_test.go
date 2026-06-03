package privacy

import (
	"strings"
	"testing"
)

func TestFingerprintIsStableAndRedacted(t *testing.T) {
	first := Fingerprint("url", " HTTPS://API.ACME.COM/Login ")
	second := Fingerprint("url", "https://api.acme.com/login")
	if first != second {
		t.Fatalf("Fingerprint should be stable across trim/case changes: %q != %q", first, second)
	}
	if len(first) != 16 {
		t.Fatalf("Fingerprint length = %d, want 16", len(first))
	}
	if strings.Contains(first, "acme") || strings.Contains(first, "api") {
		t.Fatalf("Fingerprint leaked raw target fragments: %q", first)
	}
	if first == Fingerprint("root", "https://api.acme.com/login") {
		t.Fatal("Fingerprint should include kind in the hash domain")
	}
	if got := Fingerprint("url", "  "); got != "" {
		t.Fatalf("Fingerprint empty value = %q, want empty string", got)
	}
}
