package modules

import "testing"

func TestWaybackURLsParseLine(t *testing.T) {
	m := &WaybackURLsModule{}

	cases := []struct {
		line    string
		wantVal string
		wantNil bool
	}{
		// URL válida de endpoint
		{"https://api.acme.com/v1/users", "https://api.acme.com/v1/users", false},
		// URL com query string — aceita
		{"https://acme.com/search?q=test", "https://acme.com/search?q=test", false},
		// URL HTTP sem path — aceita
		{"http://acme.com/login", "http://acme.com/login", false},
		// PNG — descartado
		{"https://acme.com/logo.png", "", true},
		// JS source map — descartado
		{"https://acme.com/bundle.js.map", "", true},
		// CSS — descartado
		{"https://acme.com/style.css", "", true},
		// woff — descartado
		{"https://acme.com/font.woff2", "", true},
		// linha vazia
		{"", "", true},
		// linha sem protocolo
		{"acme.com/page", "", true},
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
			t.Errorf("ParseLine(%q) = nil, esperava %q", c.line, c.wantVal)
			continue
		}
		if out.Value != c.wantVal {
			t.Errorf("ParseLine(%q) value = %q, esperava %q", c.line, out.Value, c.wantVal)
		}
		if out.Type != OutputURL {
			t.Errorf("ParseLine(%q) type = %q, esperava OutputURL", c.line, out.Type)
		}
	}
}

func TestWaybackURLsBuildCommand(t *testing.T) {
	m := &WaybackURLsModule{}
	ctx := &ScanContext{RootDomain: "acme.com", Profile: "standard"}

	cmd, err := m.BuildCommand(ctx)
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if cmd.Binary != "waybackurls" {
		t.Errorf("Binary = %q, esperava waybackurls", cmd.Binary)
	}
	// waybackurls não precisa de args — lê domínio do stdin
	if len(cmd.Args) != 0 {
		t.Errorf("Args = %v, esperava vazio (stdin)", cmd.Args)
	}
}

func TestWaybackURLsMetadata(t *testing.T) {
	m := &WaybackURLsModule{}

	if m.Intensity() != IntensityPassive {
		t.Errorf("Intensity = %d, esperava IntensityPassive (%d)", m.Intensity(), IntensityPassive)
	}
	if len(m.Preconditions()) != 1 || m.Preconditions()[0] != KeyRootDomain {
		t.Errorf("Preconditions = %v, esperava [KeyRootDomain]", m.Preconditions())
	}
}
