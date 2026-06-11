package api

import (
	"encoding/json"
	"net/http"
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

type responseWriterWithoutFlusher struct {
	header http.Header
	status int
	body   strings.Builder
}

func (w *responseWriterWithoutFlusher) Header() http.Header {
	if w.header == nil {
		w.header = make(http.Header)
	}
	return w.header
}

func (w *responseWriterWithoutFlusher) Write(data []byte) (int, error) {
	return w.body.Write(data)
}

func (w *responseWriterWithoutFlusher) WriteHeader(status int) {
	w.status = status
}

func TestHandleSSEWithoutFlusherReturnsOpaqueJSONError(t *testing.T) {
	srv := &Server{emitter: NewSSEEmitter()}
	writer := &responseWriterWithoutFlusher{}
	srv.handleSSE(writer, httptestRequest(t))

	if writer.status != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", writer.status, http.StatusInternalServerError)
	}
	if got := writer.Header().Get("Content-Type"); !strings.Contains(got, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", got)
	}
	if strings.Contains(writer.body.String(), "SSE not supported") {
		t.Fatalf("response leaked internal SSE error: %s", writer.body.String())
	}
	var got map[string]string
	if err := json.Unmarshal([]byte(writer.body.String()), &got); err != nil {
		t.Fatalf("decode response %q: %v", writer.body.String(), err)
	}
	if got["error"] != "internal server error" {
		t.Fatalf("error = %q, want opaque internal server error", got["error"])
	}
	srv.emitter.mu.RLock()
	clients := len(srv.emitter.clients)
	srv.emitter.mu.RUnlock()
	if clients != 0 {
		t.Fatalf("SSE client registered without flusher: %d", clients)
	}
}

func httptestRequest(t *testing.T) *http.Request {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, "/events", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	return req
}
