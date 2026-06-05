package modules

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestHTTPHelpersHonorCanceledContext(t *testing.T) {
	var hits int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		atomic.AddInt64(&hits, 1)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"data":{"__typename":"Query"}}`))
	}))
	defer server.Close()

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	client := &http.Client{Timeout: time.Second}

	if _, _, code := httpFetchBody(ctx, client, server.URL); code != 0 {
		t.Fatalf("httpFetchBody with canceled context returned status %d, want 0", code)
	}
	if code := httpStatusCode(ctx, client, server.URL); code != 0 {
		t.Fatalf("httpStatusCode with canceled context returned status %d, want 0", code)
	}
	if loc, code := probeRedirect(ctx, client, server.URL); loc != "" || code != 0 {
		t.Fatalf("probeRedirect with canceled context returned loc=%q status=%d, want empty/0", loc, code)
	}
	if body, code := fetchBody(ctx, client, server.URL, 1024); body != "" || code != 0 {
		t.Fatalf("fetchBody with canceled context returned body=%q status=%d, want empty/0", body, code)
	}
	if body, code := fetchBodyVerb(ctx, client, http.MethodGet, server.URL); body != "" || code != 0 {
		t.Fatalf("fetchBodyVerb with canceled context returned body=%q status=%d, want empty/0", body, code)
	}
	if allow := optionsAllow(ctx, client, server.URL); allow != "" {
		t.Fatalf("optionsAllow with canceled context returned %q, want empty", allow)
	}
	if _, _, code := httpProbeBody(ctx, client, server.URL); code != 0 {
		t.Fatalf("httpProbeBody with canceled context returned status %d, want 0", code)
	}
	if code, body := gqlPost(ctx, client, server.URL, gqlTypenameQuery); code != 0 || body != "" {
		t.Fatalf("gqlPost with canceled context returned status=%d body=%q, want 0/empty", code, body)
	}
	if findings := checkGraphQLCORS(ctx, client, server.URL, "example.com"); len(findings) != 0 {
		t.Fatalf("checkGraphQLCORS with canceled context returned %d findings, want 0", len(findings))
	}

	if got := atomic.LoadInt64(&hits); got != 0 {
		t.Fatalf("canceled HTTP helpers reached test server %d times, want 0", got)
	}
}
