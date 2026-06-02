package modules

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSimpleReconParseLine(t *testing.T) {
	m := &SimpleReconModule{}

	cases := []struct {
		line    string
		wantVal string
		wantNil bool
	}{
		// subdomain válido
		{`{"domain":"acme.com","subdomain":"api.acme.com","type":"subdomain"}`, "api.acme.com", false},
		// tld_variant aceito
		{`{"domain":"acme.com","subdomain":"acme.net","type":"tld_variant"}`, "acme.net", false},
		// extra_ip descartado
		{`{"domain":"acme.com","subdomain":"1.2.3.4","type":"extra_ip"}`, "", true},
		// extra_host descartado
		{`{"domain":"acme.com","subdomain":"other.com","type":"extra_host"}`, "", true},
		// linha vazia
		{"", "", true},
		// linha de progresso (não json)
		{"[*] Running passive sources...", "", true},
		// json inválido
		{"{invalid}", "", true},
	}

	for _, c := range cases {
		out, err := m.ParseLine(c.line)
		if err != nil {
			t.Errorf("ParseLine(%q) erro inesperado: %v", c.line, err)
			continue
		}
		if c.wantNil {
			if out != nil {
				t.Errorf("ParseLine(%q) = %+v, esperava nil", c.line, out)
			}
			continue
		}
		if out == nil {
			t.Errorf("ParseLine(%q) = nil, esperava output com valor %q", c.line, c.wantVal)
			continue
		}
		if out.Value != c.wantVal {
			t.Errorf("ParseLine(%q) value = %q, esperava %q", c.line, out.Value, c.wantVal)
		}
		if out.AssetType != "subdomain" {
			t.Errorf("ParseLine(%q) assetType = %q, esperava subdomain", c.line, out.AssetType)
		}
	}
}

func TestSimpleReconBuildCommand(t *testing.T) {
	pythonPath := fakeModernPython(t)
	t.Setenv("ORBIT_PYTHON", pythonPath)

	m := &SimpleReconModule{}
	ctx := &ScanContext{
		RootDomain: "acme.com",
		Profile:    "standard",
		DataDir:    "/tmp/.orbit",
	}

	cmd, err := m.BuildCommand(ctx)
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if cmd.Binary != pythonPath {
		t.Errorf("Binary = %q, esperava Python resolvido %q", cmd.Binary, pythonPath)
	}

	// verifica args obrigatórios
	hasNdjson, hasNoBanner, hasDomain := false, false, false
	for i, arg := range cmd.Args {
		if arg == "ndjson" {
			hasNdjson = true
		}
		if arg == "--no-banner" {
			hasNoBanner = true
		}
		if arg == "-d" && i+1 < len(cmd.Args) && cmd.Args[i+1] == "acme.com" {
			hasDomain = true
		}
	}
	if !hasNdjson {
		t.Error("args não contém --output ndjson")
	}
	if !hasNoBanner {
		t.Error("args não contém --no-banner")
	}
	if !hasDomain {
		t.Error("args não contém -d acme.com")
	}

	// aggressive deve incluir brute
	ctx.Profile = "aggressive"
	cmd, _ = m.BuildCommand(ctx)
	hasBrute := false
	for _, arg := range cmd.Args {
		if arg == "--brute" {
			hasBrute = true
		}
	}
	if !hasBrute {
		t.Error("perfil aggressive não incluiu --brute")
	}
}

func fakeModernPython(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "python3")
	if err := os.WriteFile(path, []byte("#!/bin/sh\necho 3.14.5\n"), 0o755); err != nil {
		t.Fatalf("write fake python: %v", err)
	}
	return path
}
