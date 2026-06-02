package modules

import "testing"

func TestWhoisParseRegistroBRLines(t *testing.T) {
	m := &WhoisModule{}

	for _, line := range []string{
		"domain:      tetraquimicametal.com.br",
		"owner:       Example Owner",
		"nserver:     ns1.example.com",
		"expires:     20270430",
		"status:      published",
	} {
		out, err := m.ParseLine(line)
		if err != nil {
			t.Fatalf("ParseLine(%q) error: %v", line, err)
		}
		if out == nil {
			t.Fatalf("ParseLine(%q) returned nil", line)
		}
		if out.AssetType != "whois_record" {
			t.Fatalf("asset type = %q, want whois_record", out.AssetType)
		}
	}
}
