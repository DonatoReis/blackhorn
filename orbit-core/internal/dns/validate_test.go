package dns

import "testing"

func TestNormalizeDomain(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{name: "plain domain", raw: "Google.COM", want: "google.com"},
		{name: "url with path", raw: "https://google.com/search?q=dns", want: "google.com"},
		{name: "domain path without protocol", raw: "sub.example.com/path", want: "sub.example.com"},
		{name: "host port", raw: "example.com:443", want: "example.com"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NormalizeDomain(tt.raw)
			if err != nil {
				t.Fatalf("NormalizeDomain() error = %v", err)
			}
			if got != tt.want {
				t.Fatalf("NormalizeDomain() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestNormalizeDomainRejectsInvalidInput(t *testing.T) {
	for _, raw := range []string{"", "1.1.1.1", "localhost", "exa_mple.com", "https://"} {
		t.Run(raw, func(t *testing.T) {
			if got, err := NormalizeDomain(raw); err == nil {
				t.Fatalf("NormalizeDomain(%q) = %q, want error", raw, got)
			}
		})
	}
}
