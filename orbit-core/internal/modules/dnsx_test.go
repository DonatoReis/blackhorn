package modules

import (
	"testing"
)

func TestDnsxOnComplete_SPFDMARCFindings(t *testing.T) {
	m := &DnsxModule{}

	// Subdomain com MX mas sem SPF/DMARC
	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "subdomain",
			Value:     "example.com",
			Properties: map[string]any{
				"mx":           []string{"mail.example.com"},
				"missing_spf":  true,
				"missing_dmarc": true,
			},
		},
	}

	extra := m.OnComplete(nil, outputs)

	spfFound, dmarcFound := false, false
	for _, o := range extra {
		if o.Finding == nil {
			continue
		}
		if o.Finding.Title == "Missing SPF Record" {
			spfFound = true
		}
		if o.Finding.Title == "Missing DMARC Record" {
			dmarcFound = true
		}
	}

	if !spfFound {
		t.Error("esperava finding de SPF ausente")
	}
	if !dmarcFound {
		t.Error("esperava finding de DMARC ausente")
	}
}

func TestDnsxOnComplete_CNAMEAsset(t *testing.T) {
	m := &DnsxModule{}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "subdomain",
			Value:     "app.example.com",
			Properties: map[string]any{
				"cname_target": "app.cloudfront.net",
				"missing_spf":  false,
				"missing_dmarc": false,
			},
		},
	}

	extra := m.OnComplete(nil, outputs)

	cnameFound := false
	for _, o := range extra {
		if o.AssetType == "dns_record" {
			if rt, _ := o.Properties["type"].(string); rt == "CNAME" {
				if o.Value == "app.cloudfront.net" {
					cnameFound = true
				}
			}
		}
	}

	if !cnameFound {
		t.Error("esperava asset dns_record CNAME para app.cloudfront.net")
	}
}

func TestDnsxParseLine_SPFDetection(t *testing.T) {
	m := &DnsxModule{}

	line := `{"host":"example.com","status_code":"NOERROR","txt":["v=spf1 include:google.com -all"],"mx":["mail.example.com"],"a":[],"aaaa":[],"cname":[],"ns":[]}`
	out, err := m.ParseLine(line)
	if err != nil {
		t.Fatalf("ParseLine erro: %v", err)
	}
	if out == nil {
		t.Fatal("esperava output não-nil")
	}

	if missingSPF, ok := out.Properties["missing_spf"].(bool); !ok || missingSPF {
		t.Error("esperava missing_spf=false quando SPF está presente")
	}
}
