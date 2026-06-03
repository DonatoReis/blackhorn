package modules

import (
	"strings"
	"testing"
)

func TestNaabuOnComplete_SensitivePortFinding(t *testing.T) {
	m := &NaabuModule{}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "port",
			Value:     "db.example.com:3306",
			Properties: map[string]any{
				"host": "db.example.com",
				"port": 3306,
				"ip":   "1.2.3.4",
			},
		},
	}

	extra := m.OnComplete(nil, outputs)

	findingFound := false
	for _, o := range extra {
		if o.Finding != nil && strings.Contains(o.Finding.Title, "MySQL") {
			if o.Finding.Severity == "critical" {
				findingFound = true
			}
		}
	}

	if !findingFound {
		t.Error("esperava finding critical para MySQL na porta 3306")
	}
}

func TestNaabuOnComplete_WebPortURL(t *testing.T) {
	m := &NaabuModule{}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "port",
			Value:     "app.example.com:8443",
			Properties: map[string]any{
				"host": "app.example.com",
				"port": 8443,
			},
		},
	}

	extra := m.OnComplete(nil, outputs)

	urlFound := false
	for _, o := range extra {
		if o.Type == OutputURL && o.Value == "https://app.example.com:8443" {
			urlFound = true
		}
	}

	if !urlFound {
		t.Error("esperava URL https://app.example.com:8443 para porta 8443")
	}
}

func TestNaabuOnComplete_SSHDoesNotGenerateNoise(t *testing.T) {
	m := &NaabuModule{}

	outputs := []Output{
		{
			Type:      OutputAsset,
			AssetType: "port",
			Value:     "host.example.com:22",
			Properties: map[string]any{
				"host": "host.example.com",
				"port": 22,
			},
		},
	}

	extra := m.OnComplete(nil, outputs)

	sshFound := false
	for _, o := range extra {
		if o.Finding != nil && strings.Contains(o.Finding.Title, "SSH") {
			sshFound = true
		}
	}

	if sshFound {
		t.Error("não deve gerar finding para SSH na porta 22 sem evidência adicional")
	}
}
