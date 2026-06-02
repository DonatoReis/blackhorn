package classifier

import "testing"

func TestClassifyBrazilianApexDomain(t *testing.T) {
	profile := Classify("tetraquimicametal.com.br")
	if profile == nil {
		t.Fatal("Classify returned nil")
	}
	if profile.Type != TypeDomain {
		t.Fatalf("type = %q, want %q", profile.Type, TypeDomain)
	}
	if profile.RootDomain != "tetraquimicametal.com.br" {
		t.Fatalf("root_domain = %q, want tetraquimicametal.com.br", profile.RootDomain)
	}
}

func TestClassifyBrazilianSubdomain(t *testing.T) {
	profile := Classify("www.tetraquimicametal.com.br")
	if profile == nil {
		t.Fatal("Classify returned nil")
	}
	if profile.Type != TypeSubdomain {
		t.Fatalf("type = %q, want %q", profile.Type, TypeSubdomain)
	}
	if profile.RootDomain != "tetraquimicametal.com.br" {
		t.Fatalf("root_domain = %q, want tetraquimicametal.com.br", profile.RootDomain)
	}
}
