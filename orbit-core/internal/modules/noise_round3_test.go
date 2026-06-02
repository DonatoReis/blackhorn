package modules

import "testing"

// ─── unfurl: third-party domain filtering ────────────────────────────────────

func TestUnfurlRejectsThirdPartyDomains(t *testing.T) {
	m := &UnfurlModule{}

	rejectCases := []string{
		"cloudfront.net",
		"d1abc123.cloudfront.net",
		"analytics.google.com",
		"www.googletagmanager.com",
		"cdn.jsdelivr.net",
		"hotjar.com",
		"segment.io",
		"doubleclick.net",
		"intercom.io",
		"adnxs.com",
		"criteo.com",
		"mixpanel.com",
		"hubspot.com",
	}

	for _, domain := range rejectCases {
		out, err := m.ParseLine(domain)
		if err != nil {
			t.Errorf("ParseLine(%q) error: %v", domain, err)
			continue
		}
		if out != nil {
			t.Errorf("ParseLine(%q) = non-nil, want nil (third-party rejected)", domain)
		}
	}
}

func TestUnfurlAcceptsInScopeDomains(t *testing.T) {
	m := &UnfurlModule{}

	acceptCases := []string{
		"api.acme.com",
		"dev.acme.com",
		"cdn.acme.com",    // CDN próprio do alvo
		"static.acme.com", // assets estáticos do alvo
		"auth.myapp.io",
	}

	for _, domain := range acceptCases {
		out, err := m.ParseLine(domain)
		if err != nil {
			t.Errorf("ParseLine(%q) error: %v", domain, err)
			continue
		}
		if out == nil {
			t.Errorf("ParseLine(%q) = nil, want output (in-scope domain)", domain)
		}
	}
}

// ─── whatweb: isVersionOlder ─────────────────────────────────────────────────

func TestIsVersionOlderFixed(t *testing.T) {
	cases := []struct {
		detected string
		minimum  string
		want     bool
		label    string
	}{
		// PHP: patch version não deve marcar como outdated quando major.minor >= mínimo
		{"8.1.0", "8.1.0", false, "PHP 8.1.0 = minimum"},
		{"8.1.29", "8.1.0", false, "PHP 8.1.29 is NOT older than 8.1.0"},
		{"8.0.30", "8.1.0", true, "PHP 8.0.30 IS older than 8.1.0"},
		{"8.2.0", "8.1.0", false, "PHP 8.2.0 is newer than 8.1.0"},
		// Apache: 2.4.58 não deve ser marcado como outdated
		{"2.4.58", "2.4.0", false, "Apache 2.4.58 is NOT older than 2.4.0"},
		{"2.4.0", "2.4.0", false, "Apache 2.4.0 = minimum"},
		{"2.2.34", "2.4.0", true, "Apache 2.2.34 IS older than 2.4.0"},
		// jQuery
		{"2.2.4", "3.0.0", true, "jQuery 2.2.4 IS older"},
		{"3.7.1", "3.0.0", false, "jQuery 3.7.1 is NOT older"},
		{"3.0.0", "3.0.0", false, "jQuery 3.0.0 = minimum"},
		// Bootstrap: 4.x é older que 5.0
		{"4.6.2", "5.0.0", true, "Bootstrap 4.6.2 IS older than 5.0"},
		{"5.3.2", "5.0.0", false, "Bootstrap 5.3.2 is NOT older than 5.0"},
		// Versão muito antiga
		{"1.0.0", "8.1.0", true, "1.0.0 IS older"},
		// Versão muito nova
		{"9.9.9", "8.1.0", false, "9.9.9 is NOT older"},
	}

	for _, c := range cases {
		got := isVersionOlder(c.detected, c.minimum)
		if got != c.want {
			t.Errorf("[%s] isVersionOlder(%q, %q) = %v, want %v",
				c.label, c.detected, c.minimum, got, c.want)
		}
	}
}
