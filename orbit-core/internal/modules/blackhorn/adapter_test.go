package blackhorn

import (
	"reflect"
	"testing"

	bhmodule "github.com/DonatoReis/blackhorn-modules/pkg/module"
	"github.com/DonatoReis/blackhorn-modules/pkg/registry"
	"github.com/orbit-security/orbit-core/internal/modules"
)

func TestAllMatchesCatalogAndUsesNativeContract(t *testing.T) {
	all := All()
	if len(all) != len(registry.All()) {
		t.Fatalf("native modules = %d, catalog = %d", len(all), len(registry.All()))
	}
	seen := make(map[string]struct{}, len(all))
	for _, mod := range all {
		if mod.BinaryName() != "" {
			t.Fatalf("%s BinaryName = %q, want empty", mod.ID(), mod.BinaryName())
		}
		if _, duplicate := seen[mod.ID()]; duplicate {
			t.Fatalf("duplicate module ID %q", mod.ID())
		}
		seen[mod.ID()] = struct{}{}
	}
}

func TestMetadataMappings(t *testing.T) {
	certs := New("certs")
	if got := certs.Preconditions(); !reflect.DeepEqual(got, []modules.ContextKey{modules.KeyRootDomain}) {
		t.Fatalf("certs preconditions = %v", got)
	}
	if got := certs.Produces(); !containsContextKey(got, modules.KeySubdomains) {
		t.Fatalf("certs produces = %v, want subdomains", got)
	}
	if got := certs.Intensity(); got != modules.IntensitySafeActive {
		t.Fatalf("certs intensity = %v", got)
	}

	portscanner := New("portscanner")
	if got := portscanner.Intensity(); got != modules.IntensityAggressive {
		t.Fatalf("portscanner intensity = %v", got)
	}
	if got := portscanner.Preconditions(); got != nil {
		t.Fatalf("multi-input preconditions = %v, want direct-target fallback", got)
	}
}

func TestGateAndOptionsResolution(t *testing.T) {
	meta := &registry.Meta{
		Name:    "test",
		Gates:   []registry.Gate{registry.GateAuthorized, registry.GateLGPD},
		Options: []registry.Option{{Key: "threads", Default: "4"}, {Key: "timeout", Default: "10"}},
	}
	ctx := &modules.ScanContext{
		ModuleSecrets: map[string]map[string]string{
			"bh.test": {"authorized": "true", "lgpd_consent": "TRUE"},
		},
		ModuleOptions: map[string]map[string]any{
			"bh.test": {"threads": 8},
		},
	}
	if !gatesSatisfied(meta, ctx) {
		t.Fatal("expected gates to be satisfied")
	}
	if got := mergedOptions(meta, ctx); !reflect.DeepEqual(got, map[string]string{
		"authorized":   "true",
		"lgpd_consent": "true",
		"threads":      "8",
		"timeout":      "10",
	}) {
		t.Fatalf("merged options = %#v", got)
	}
	delete(ctx.ModuleSecrets["bh.test"], "authorized")
	if gatesSatisfied(meta, ctx) {
		t.Fatal("missing gate should block native execution")
	}
}

func TestPromoteContextDeduplicates(t *testing.T) {
	ctx := &modules.ScanContext{RootDomain: "example.com"}
	output := modules.Output{AssetType: "subdomain", Value: "api.example.com"}
	promoteContext(ctx, output)
	promoteContext(ctx, output)
	if got := ctx.Subdomains; !reflect.DeepEqual(got, []string{"api.example.com"}) {
		t.Fatalf("subdomains = %v", got)
	}
	promoteContext(ctx, modules.Output{AssetType: "subdomain", Value: "outside.test"})
	if len(ctx.Subdomains) != 1 {
		t.Fatalf("out-of-scope subdomain promoted: %v", ctx.Subdomains)
	}
}

func TestFindingAssetOutputHonorsPromotionVeto(t *testing.T) {
	finding := bhmodule.Finding{
		Type: "reported_service_reference",
		URL:  "https://www.shodan.io/host/203.0.113.10",
		Extra: map[string]string{
			"ip":                 "203.0.113.10",
			"promote_to_context": "false",
		},
	}
	if output, ok := findingAssetOutput(finding); ok {
		t.Fatalf("finding with promotion veto produced asset: %+v", output)
	}

	finding.Extra["promote_to_context"] = "true"
	output, ok := findingAssetOutput(finding)
	if !ok || output.AssetType != "ip" || output.Value != "203.0.113.10" {
		t.Fatalf("legacy type mapping should remain active without veto: %+v, %v", output, ok)
	}
}

func containsContextKey(values []modules.ContextKey, want modules.ContextKey) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}
