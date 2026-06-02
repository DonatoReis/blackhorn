package executor

import (
	"testing"

	"github.com/orbit-security/orbit-core/internal/modules"
)

// ─── isSubdomainInScope ───────────────────────────────────────────────────────

func TestIsSubdomainInScope(t *testing.T) {
	cases := []struct {
		subdomain  string
		rootDomain string
		want       bool
	}{
		// Diretos — em scope
		{"acme.com", "acme.com", true},
		{"api.acme.com", "acme.com", true},
		{"dev.api.acme.com", "acme.com", true},
		{"staging.acme.com", "acme.com", true},
		// Fora de scope
		{"evil.com", "acme.com", false},
		{"acme.com.evil.com", "acme.com", false}, // subdomain hijack attempt
		{"notacme.com", "acme.com", false},
		{"xacme.com", "acme.com", false},
		// Root vazio = aceita tudo (target sem domain)
		{"anything.com", "", true},
		// Case insensitive
		{"API.ACME.COM", "acme.com", true},
	}

	for _, c := range cases {
		got := isSubdomainInScope(c.subdomain, c.rootDomain)
		if got != c.want {
			t.Errorf("isSubdomainInScope(%q, %q) = %v, want %v",
				c.subdomain, c.rootDomain, got, c.want)
		}
	}
}

// ─── isURLInScope ─────────────────────────────────────────────────────────────

func TestIsURLInScope(t *testing.T) {
	cases := []struct {
		rawURL     string
		rootDomain string
		want       bool
	}{
		// Em scope
		{"https://api.acme.com/v1/users", "acme.com", true},
		{"https://acme.com/login", "acme.com", true},
		{"http://dev.acme.com:8080/api", "acme.com", true},
		// Fora de scope
		{"https://evil.com/page", "acme.com", false},
		{"https://sub.evil.com/path", "acme.com", false},
		// URL inválida = aceita (será filtrada downstream)
		{"not-a-url", "acme.com", true},
		// Root vazio = aceita tudo
		{"https://anything.com", "", true},
	}

	for _, c := range cases {
		got := isURLInScope(c.rawURL, c.rootDomain)
		if got != c.want {
			t.Errorf("isURLInScope(%q, %q) = %v, want %v",
				c.rawURL, c.rootDomain, got, c.want)
		}
	}
}

// ─── isWildcardConfirmed ──────────────────────────────────────────────────────

func TestIsWildcardConfirmed(t *testing.T) {
	cases := []struct {
		source string
		ip     string
		want   bool
	}{
		// Fontes com confirmação DNS ativa → promove ao contexto mesmo com wildcard
		{"dnsx", "", true},
		{"dnsx_a", "", true},
		{"dnsx_aaaa", "", true},
		{"subfinder_resolved", "", true},
		{"naabu", "", true},
		// IP presente = confirmação inline do subfinder
		{"subfinder", "1.2.3.4", true},
		// Fontes passivas sem confirmação DNS — bloqueadas quando wildcard ativo
		{"openssl_san", "", false},
		{"simplerecon", "", false},
		{"unfurl", "", false},
		{"waybackurls", "", false},
		{"uro", "", false},
		// Sem source e sem IP
		{"", "", false},
	}

	for _, c := range cases {
		props := map[string]any{"source": c.source}
		if c.ip != "" {
			props["ip"] = c.ip
		}
		output := &modules.Output{Properties: props}
		got := isWildcardConfirmed("test.acme.com", output)
		if got != c.want {
			t.Errorf("isWildcardConfirmed(source=%q, ip=%q) = %v, want %v",
				c.source, c.ip, got, c.want)
		}
	}
}
