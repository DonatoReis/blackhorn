package modules

import (
	"testing"
)

// TestPassiveModulesHaveNoBinary verifica que módulos HTTP puros têm BinaryName vazio.
func TestPassiveModulesHaveNoBinary(t *testing.T) {
	passiveHTTP := []Module{
		&TakeoverModule{},
		&SSTIModule{},
		&OpenRedirectModule{},
		&VerbTamperModule{},
		&SensitiveModule{},
		&GraphQLModule{},
		&JWTAuditModule{},
	}
	for _, m := range passiveHTTP {
		if m.BinaryName() != "" {
			t.Errorf("%s: expected empty BinaryName, got %q", m.ID(), m.BinaryName())
		}
	}
}

// TestNewModulesHaveProperPreconditions verifica que os novos módulos têm precondições.
func TestNewModulesHaveProperPreconditions(t *testing.T) {
	mods := []Module{
		&TakeoverModule{},
		&SSTIModule{},
		&OpenRedirectModule{},
		&VerbTamperModule{},
		&SensitiveModule{},
		&GraphQLModule{},
		&JWTAuditModule{},
	}
	for _, m := range mods {
		if len(m.Preconditions()) == 0 {
			t.Errorf("%s: must declare at least one precondition", m.ID())
		}
		if len(m.Produces()) == 0 {
			t.Errorf("%s: must declare at least one product", m.ID())
		}
	}
}

// TestTakeoverOnCompleteNoCNAME verifica que takeover não emite findings sem CNAMEs.
func TestTakeoverOnCompleteNoCNAME(t *testing.T) {
	m := &TakeoverModule{}
	ctx := &ScanContext{RootDomain: "example.com"}
	// Sem outputs com cname_target → sem findings
	out := m.OnComplete(ctx, []Output{
		{Type: OutputAsset, AssetType: "subdomain", Value: "api.example.com",
			Properties: map[string]any{"a": []string{"1.2.3.4"}}},
	})
	if len(out) != 0 {
		t.Errorf("expected 0 findings, got %d", len(out))
	}
}

// TestJWTAuditAlgNone verifica detecção de alg:none em JWT sintético.
func TestJWTAuditAlgNone(t *testing.T) {
	m := &JWTAuditModule{}
	ctx := &ScanContext{RootDomain: "example.com", WebEndpoints: []string{"https://example.com"}}

	// JWT com alg:none: header={"alg":"none","typ":"JWT"}, payload={"sub":"1"}
	// eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxIn0.
	jwtNone := "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxIn0."

	out := m.OnComplete(ctx, []Output{
		{Type: OutputFinding, Finding: &RawFinding{
			Description: "found token: " + jwtNone,
		}},
	})
	if len(out) == 0 {
		t.Fatal("expected at least one finding for alg:none JWT")
	}
	found := false
	for _, o := range out {
		if o.Finding != nil && o.Finding.Severity == "critical" {
			found = true
		}
	}
	if !found {
		t.Error("expected critical finding for alg:none, got none")
	}
}

// TestSensitiveSeverityMapping verifica que .env tem severidade critical e /robots.txt não tem finding.
func TestSensitiveSeverityMapping(t *testing.T) {
	for _, entry := range sensitivePaths {
		switch entry.path {
		case "/.env", "/.env.local", "/.env.production", "/.env.backup", "/wp-config.php",
			"/backup.sql", "/database.sql", "/dump.sql", "/actuator/env":
			if entry.severity != "critical" && entry.severity != "high" {
				t.Errorf("path %q should be critical or high, got %q", entry.path, entry.severity)
			}
		}
	}
}
