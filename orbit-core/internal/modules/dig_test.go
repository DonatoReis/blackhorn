package modules

import "testing"

func TestDigOnComplete_WeakSPF(t *testing.T) {
	m := &DigModule{}
	ctx := &ScanContext{RootDomain: "example.com"}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "dns_record",
			Value:     "v=spf1 include:google.com +all",
			Properties: map[string]any{
				"record_type": "TXT",
				"subtype":     "spf",
			},
		},
		{
			Type:      OutputAsset,
			AssetType: "dns_record",
			Value:     "mail.example.com",
			Properties: map[string]any{
				"record_type": "MX",
			},
		},
	}

	extra := m.OnComplete(ctx, outputs)

	weakSPFFound := false
	for _, o := range extra {
		if o.Finding != nil && o.Finding.Title == "Weak SPF Policy (+all)" {
			weakSPFFound = true
		}
	}

	if !weakSPFFound {
		t.Error("esperava finding de SPF +all (weak policy)")
	}
}

func TestDigOnComplete_MissingDMARC(t *testing.T) {
	m := &DigModule{}
	ctx := &ScanContext{RootDomain: "example.com"}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "dns_record",
			Value:     "v=spf1 include:google.com -all",
			Properties: map[string]any{
				"record_type": "TXT",
				"subtype":     "spf",
			},
		},
		{
			Type:      OutputAsset,
			AssetType: "dns_record",
			Value:     "mail.example.com",
			Properties: map[string]any{
				"record_type": "MX",
			},
		},
	}

	extra := m.OnComplete(ctx, outputs)

	dmarcFound := false
	for _, o := range extra {
		if o.Finding != nil && o.Finding.Title == "Missing DMARC Record" {
			dmarcFound = true
		}
	}

	if !dmarcFound {
		t.Error("esperava finding de DMARC ausente")
	}
}

func TestDigParseLine_TXTSubtype(t *testing.T) {
	m := &DigModule{}

	line := `example.com. 300 IN TXT "v=spf1 include:google.com -all"`
	out, err := m.ParseLine(line)
	if err != nil {
		t.Fatalf("ParseLine erro: %v", err)
	}
	if out == nil {
		t.Fatal("esperava output não-nil")
	}

	subtype, _ := out.Properties["subtype"].(string)
	if subtype != "spf" {
		t.Errorf("subtype = %q, esperava 'spf'", subtype)
	}
}

func TestDigParseLine_PrivateIP(t *testing.T) {
	m := &DigModule{}

	line := `example.com. 300 IN A 192.168.1.1`
	out, _ := m.ParseLine(line)
	if out != nil {
		t.Error("esperava nil para IP privado 192.168.1.1")
	}
}
