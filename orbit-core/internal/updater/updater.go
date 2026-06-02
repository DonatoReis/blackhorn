// Package updater verifica assinaturas ed25519 em manifestos de auto-update.
// O fluxo Tauri Updater espera: GET /updates/{target}/{arch}/{version} → JSON com "signature".
// A chave pública é embutida em tempo de compilação via ldflags ou lida de arquivo.
package updater

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// UpdateManifest é o formato esperado pelo Tauri updater v2.
type UpdateManifest struct {
	Version   string            `json:"version"`
	Notes     string            `json:"notes"`
	PubDate   string            `json:"pub_date"`
	Platforms map[string]PlatformAsset `json:"platforms"`
}

// PlatformAsset é o asset por plataforma (darwin-aarch64, darwin-x86_64, linux-x86_64, etc).
type PlatformAsset struct {
	Signature string `json:"signature"` // base64(ed25519 sig do .tar.gz)
	URL       string `json:"url"`
}

var (
	ErrNoPublicKey   = errors.New("updater: no public key configured")
	ErrInvalidSig    = errors.New("updater: invalid signature")
	ErrManifestEmpty = errors.New("updater: manifest is empty")
)

// Verifier verifica assinaturas ed25519 em manifestos de update.
type Verifier struct {
	pubKey ed25519.PublicKey
}

// NewVerifier cria um Verifier a partir de uma chave pública em base64.
// Se pubKeyB64 for vazio, tenta ler de pubKeyPath.
func NewVerifier(pubKeyB64, pubKeyPath string) (*Verifier, error) {
	if pubKeyB64 == "" && pubKeyPath != "" {
		raw, err := os.ReadFile(pubKeyPath)
		if err != nil {
			return nil, fmt.Errorf("updater: read public key: %w", err)
		}
		pubKeyB64 = strings.TrimSpace(string(raw))
	}
	if pubKeyB64 == "" {
		return &Verifier{}, nil // modo permissivo — sem chave não verifica
	}
	decoded, err := base64.StdEncoding.DecodeString(pubKeyB64)
	if err != nil {
		return nil, fmt.Errorf("updater: decode public key: %w", err)
	}
	if len(decoded) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("updater: public key must be %d bytes, got %d", ed25519.PublicKeySize, len(decoded))
	}
	return &Verifier{pubKey: ed25519.PublicKey(decoded)}, nil
}

// HasKey retorna true se a chave pública está configurada.
func (v *Verifier) HasKey() bool {
	return len(v.pubKey) > 0
}

// VerifyManifest verifica a assinatura de cada plataforma no manifesto.
// Retorna nil se todas as assinaturas forem válidas ou se não houver chave configurada.
func (v *Verifier) VerifyManifest(raw []byte) error {
	if !v.HasKey() {
		return nil // sem chave = modo desenvolvimento, não verifica
	}
	if len(raw) == 0 {
		return ErrManifestEmpty
	}
	var m UpdateManifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return fmt.Errorf("updater: parse manifest: %w", err)
	}
	for platform, asset := range m.Platforms {
		if asset.Signature == "" {
			return fmt.Errorf("updater: missing signature for platform %s", platform)
		}
		sig, err := base64.StdEncoding.DecodeString(asset.Signature)
		if err != nil {
			return fmt.Errorf("updater: decode signature for %s: %w", platform, err)
		}
		// A mensagem assinada é a URL do asset — convenção do Tauri updater
		if !ed25519.Verify(v.pubKey, []byte(asset.URL), sig) {
			return fmt.Errorf("%w: platform %s", ErrInvalidSig, platform)
		}
	}
	return nil
}

// DefaultPublicKeyPath retorna o caminho padrão da chave pública de update.
func DefaultPublicKeyPath(dataDir string) string {
	return filepath.Join(dataDir, "orbit-updater.key.pub")
}
