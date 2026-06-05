package privacy

import (
	"encoding/json"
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

func TestSanitizeTextRedactsCommonSensitiveShapes(t *testing.T) {
	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	input := "Authorization: Bearer " + bearer + " token=plain https://x.test/?api_" + "key=value " + githubLike

	got := SanitizeText(input)

	for _, leaked := range []string{bearer, "token=plain", "api_key=value", githubLike} {
		if strings.Contains(got, leaked) {
			t.Fatalf("SanitizeText leaked %q in %q", leaked, got)
		}
	}
	if !strings.Contains(got, Redacted) {
		t.Fatalf("SanitizeText = %q, want redaction marker", got)
	}
}

func TestSanitizeAuditValueRedactsSensitiveKeysAndNestedStrings(t *testing.T) {
	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	credentialURL := "https://user:" + "pass@example.test/?api_" + "key=value"
	input := map[string]any{
		"message":        "Authorization: Bearer " + bearer + " " + githubLike,
		"api_" + "token": "plain-value",
		"nested": map[string]any{
			"pass" + "word": "nested-value",
			"url":           credentialURL,
		},
		"items": []any{
			"refresh_" + "token=value",
			map[string]any{"authorization": "Bearer list-value"},
		},
	}

	got := SanitizeAuditValue(input)
	raw, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("marshal sanitized audit value: %v", err)
	}
	text := string(raw)

	for _, leaked := range []string{bearer, githubLike, "plain-value", "nested-value", "list-value", "api_key=value", "pass@"} {
		if strings.Contains(text, leaked) {
			t.Fatalf("SanitizeAuditValue leaked %q in %s", leaked, text)
		}
	}
	if !strings.Contains(text, Redacted) {
		t.Fatalf("SanitizeAuditValue = %s, want redaction marker", text)
	}
}

func TestSanitizeEventValueBoundsLargeStrings(t *testing.T) {
	secret := "abc.def.ghi"
	longLine := "Authorization: Bearer " + secret + " " + strings.Repeat("x", maxEventStringBytes*2)

	got := SanitizeEventValue(map[string]any{
		"line": longLine,
	}).(map[string]any)
	line, ok := got["line"].(string)
	if !ok {
		t.Fatalf("line type = %T, want string", got["line"])
	}
	if strings.Contains(line, secret) {
		t.Fatalf("SanitizeEventValue leaked secret: %q", line)
	}
	if len(line) > maxEventStringBytes {
		t.Fatalf("SanitizeEventValue line length = %d, want <= %d", len(line), maxEventStringBytes)
	}
	if !strings.HasSuffix(line, "…") {
		t.Fatalf("SanitizeEventValue line should indicate truncation, got suffix %q", line[len(line)-3:])
	}
}

func TestSanitizeAuditValueDoesNotApplyEventStringLimit(t *testing.T) {
	longLine := strings.Repeat("a", maxEventStringBytes+256)

	got := SanitizeAuditValue(map[string]any{
		"line": longLine,
	}).(map[string]any)
	line, ok := got["line"].(string)
	if !ok {
		t.Fatalf("line type = %T, want string", got["line"])
	}
	if len(line) != len(longLine) {
		t.Fatalf("SanitizeAuditValue line length = %d, want %d", len(line), len(longLine))
	}
}
