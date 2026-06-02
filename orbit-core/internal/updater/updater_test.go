package updater

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"testing"
)

func TestNewVerifier_NoKey(t *testing.T) {
	v, err := NewVerifier("", "")
	if err != nil {
		t.Fatalf("sem chave não deve retornar erro: %v", err)
	}
	if v.HasKey() {
		t.Error("HasKey deve ser false quando não há chave configurada")
	}
}

func TestNewVerifier_InvalidBase64(t *testing.T) {
	_, err := NewVerifier("not-valid-base64!!!", "")
	if err == nil {
		t.Error("esperava erro com base64 inválido")
	}
}

func TestNewVerifier_WrongKeySize(t *testing.T) {
	_, err := NewVerifier(base64.StdEncoding.EncodeToString([]byte("tooshort")), "")
	if err == nil {
		t.Error("esperava erro com chave de tamanho errado")
	}
}

func TestVerifyManifest_NoKey_AlwaysPasses(t *testing.T) {
	v, _ := NewVerifier("", "")
	// Sem chave, qualquer manifesto passa
	if err := v.VerifyManifest([]byte(`{"version":"1.0.0"}`)); err != nil {
		t.Errorf("sem chave deve passar qualquer manifesto: %v", err)
	}
}

func TestVerifyManifest_ValidSignature(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}

	assetURL := "https://example.com/orbit-1.0.0.tar.gz"
	sig := ed25519.Sign(priv, []byte(assetURL))

	manifest := UpdateManifest{
		Version: "1.0.0",
		Notes:   "test release",
		Platforms: map[string]PlatformAsset{
			"darwin-aarch64": {
				Signature: base64.StdEncoding.EncodeToString(sig),
				URL:       assetURL,
			},
		},
	}
	raw, _ := json.Marshal(manifest)

	v, err := NewVerifier(base64.StdEncoding.EncodeToString(pub), "")
	if err != nil {
		t.Fatalf("NewVerifier erro: %v", err)
	}

	if err := v.VerifyManifest(raw); err != nil {
		t.Errorf("assinatura válida deve passar: %v", err)
	}
}

func TestVerifyManifest_InvalidSignature(t *testing.T) {
	pub, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}

	// Assina com chave diferente
	_, otherPriv, _ := ed25519.GenerateKey(rand.Reader)
	assetURL := "https://example.com/orbit-1.0.0.tar.gz"
	wrongSig := ed25519.Sign(otherPriv, []byte(assetURL))

	manifest := UpdateManifest{
		Version: "1.0.0",
		Platforms: map[string]PlatformAsset{
			"darwin-aarch64": {
				Signature: base64.StdEncoding.EncodeToString(wrongSig),
				URL:       assetURL,
			},
		},
	}
	raw, _ := json.Marshal(manifest)

	v, err := NewVerifier(base64.StdEncoding.EncodeToString(pub), "")
	if err != nil {
		t.Fatal(err)
	}

	if err := v.VerifyManifest(raw); err == nil {
		t.Error("assinatura inválida deve retornar erro")
	}
}

func TestVerifyManifest_MissingSignature(t *testing.T) {
	pub, _, _ := ed25519.GenerateKey(rand.Reader)
	v, _ := NewVerifier(base64.StdEncoding.EncodeToString(pub), "")

	manifest := UpdateManifest{
		Version: "1.0.0",
		Platforms: map[string]PlatformAsset{
			"darwin-aarch64": {Signature: "", URL: "https://example.com/file.tar.gz"},
		},
	}
	raw, _ := json.Marshal(manifest)

	if err := v.VerifyManifest(raw); err == nil {
		t.Error("assinatura ausente deve retornar erro")
	}
}
