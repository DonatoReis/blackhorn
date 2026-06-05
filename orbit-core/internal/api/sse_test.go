package api

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/privacy"
)

func TestSSEEmitterSanitizesPayloadBeforeDelivery(t *testing.T) {
	emitter := NewSSEEmitter()
	ch := make(chan sseEvent, 1)
	emitter.mu.Lock()
	emitter.clients[ch] = struct{}{}
	emitter.mu.Unlock()

	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	credentialURL := "https://user:" + "pass@example.test/?api_" + "key=value"
	emitter.Emit("tool:download_error", map[string]any{
		"message":        "Authorization: Bearer " + bearer + " token=plain " + githubLike + " " + credentialURL,
		"api_" + "token": "plain-value",
		"nested": map[string]any{
			"authorization": "Bearer nested-value",
			"url":           credentialURL,
		},
	})

	var ev sseEvent
	select {
	case ev = <-ch:
	case <-time.After(time.Second):
		t.Fatal("expected SSE event")
	}
	if ev.Event != "tool:download_error" {
		t.Fatalf("event = %q, want tool:download_error", ev.Event)
	}
	raw := string(ev.Payload)
	for _, leaked := range []string{bearer, "token=plain", githubLike, "plain-value", "nested-value", "api_key=value", "pass@"} {
		if strings.Contains(raw, leaked) {
			t.Fatalf("SSE payload leaked %q in %s", leaked, raw)
		}
	}
	if !strings.Contains(raw, privacy.Redacted) {
		t.Fatalf("SSE payload = %s, want redaction marker", raw)
	}

	var decoded map[string]any
	if err := json.Unmarshal(ev.Payload, &decoded); err != nil {
		t.Fatalf("decode event payload %q: %v", raw, err)
	}
	if decoded["api_token"] != privacy.Redacted {
		t.Fatalf("api_token = %v, want redacted", decoded["api_token"])
	}
}
