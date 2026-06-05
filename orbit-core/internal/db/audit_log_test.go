package db

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/orbit-security/orbit-core/internal/privacy"
)

func TestAuditLogSanitizesSensitiveDetails(t *testing.T) {
	ctx := context.Background()
	database, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	bearer := "abc.def.ghi"
	githubLike := "github_pat_" + "abcdefghijklmnopqrstuvwxyz"
	credentialURL := "https://user:" + "pass@example.test/?api_" + "key=value"
	details := map[string]any{
		"message":        "Authorization: Bearer " + bearer + " token=plain " + githubLike + " " + credentialURL,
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

	if err := database.AuditLog(ctx, "test.action", "scan", "scan-1", details); err != nil {
		t.Fatalf("AuditLog: %v", err)
	}
	events, err := database.GetAuditLog(ctx, "scan-1", 10)
	if err != nil {
		t.Fatalf("GetAuditLog: %v", err)
	}
	if len(events) != 1 {
		t.Fatalf("audit events = %d, want 1: %+v", len(events), events)
	}
	raw, ok := events[0]["details"].(string)
	if !ok {
		t.Fatalf("details should be string: %+v", events[0])
	}

	for _, leaked := range []string{bearer, "token=plain", githubLike, "plain-value", "nested-value", "list-value", "api_key=value", "pass@"} {
		if strings.Contains(raw, leaked) {
			t.Fatalf("AuditLog leaked %q in %s", leaked, raw)
		}
	}
	if !strings.Contains(raw, privacy.Redacted) {
		t.Fatalf("AuditLog details = %s, want redaction marker", raw)
	}

	var decoded map[string]any
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		t.Fatalf("decode details %q: %v", raw, err)
	}
	if decoded["api_token"] != privacy.Redacted {
		t.Fatalf("api_token = %v, want redacted", decoded["api_token"])
	}
}

func TestGetAuditLogPagePaginates(t *testing.T) {
	ctx := context.Background()
	database, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	base := time.Date(2026, 6, 5, 13, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		if _, err := database.ExecContext(ctx,
			`INSERT INTO audit_log (id, action, entity_type, entity_id, details, timestamp)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			fmt.Sprintf("audit-%d", i),
			fmt.Sprintf("scan.event.%d", i),
			"scan",
			"scan-1",
			"{}",
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
		); err != nil {
			t.Fatalf("insert audit log %d: %v", i, err)
		}
	}

	events, err := database.GetAuditLogPage(ctx, "scan-1", 2, 2)
	if err != nil {
		t.Fatalf("GetAuditLogPage: %v", err)
	}
	if len(events) != 2 {
		t.Fatalf("audit events = %d, want 2", len(events))
	}
	if events[0]["action"] != "scan.event.2" || events[1]["action"] != "scan.event.3" {
		t.Fatalf("audit page actions = [%v %v], want [scan.event.2 scan.event.3]", events[0]["action"], events[1]["action"])
	}
}
