package modules

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// JWTAuditModule analisa tokens JWT encontrados nas URLs e outputs do scan.
// Detecta:
//   - alg:none → assinatura ignorada (critical)
//   - HS* em sistema que pode usar RSA → confusion attack (high)
//   - Token sem campo exp → eterno (medium)
//   - Dados sensíveis no payload (high)
//   - Token expirado (info)
//
// Módulo passivo: sem invocação de binário, analisa os outputs do scan.
type JWTAuditModule struct{}

func (m *JWTAuditModule) ID() string           { return "web.jwtaudit" }
func (m *JWTAuditModule) Name() string         { return "jwtaudit" }
func (m *JWTAuditModule) BinaryName() string   { return "" }
func (m *JWTAuditModule) Intensity() Intensity { return IntensityPassive }

func (m *JWTAuditModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *JWTAuditModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

// jwtPattern detecta tokens JWT em texto livre (header.payload.sig).
var jwtPattern = regexp.MustCompile(`eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*`)

func (m *JWTAuditModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *JWTAuditModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *JWTAuditModule) OnComplete(ctx *ScanContext, outputs []Output) []Output {
	moduleID := m.ID()
	maxTokens := optionInt(ctx, moduleID, "max_tokens", 100, 1, 1000)
	sensitiveKeys := splitCSV(optionString(ctx, moduleID, "sensitive_keys", "password,passwd,secret,key,private,token,api_key,apikey"))
	// Extrai JWTs dos valores e properties dos outputs (URLs, findings, assets)
	seen := make(map[string]struct{})
	var tokens []string

	for _, o := range outputs {
		// Busca em valores de output
		for _, tok := range jwtPattern.FindAllString(o.Value, -1) {
			if _, dup := seen[tok]; !dup {
				seen[tok] = struct{}{}
				tokens = append(tokens, tok)
				if len(tokens) >= maxTokens {
					break
				}
			}
		}
		if len(tokens) >= maxTokens {
			break
		}
		// Busca em descriptions de findings
		if o.Finding != nil {
			for _, tok := range jwtPattern.FindAllString(o.Finding.Description, -1) {
				if _, dup := seen[tok]; !dup {
					seen[tok] = struct{}{}
					tokens = append(tokens, tok)
					if len(tokens) >= maxTokens {
						break
					}
				}
			}
		}
		if len(tokens) >= maxTokens {
			break
		}
	}

	if len(tokens) == 0 {
		return nil
	}

	var findings []Output
	for _, token := range tokens {
		findings = append(findings, analyzeJWT(token, sensitiveKeys)...)
	}
	return findings
}

type jwtClaims struct {
	Alg string `json:"alg"` // header
	Exp *int64 `json:"exp"` // payload
}

func analyzeJWT(token string, sensitiveKeys []string) []Output {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil
	}

	header, err := decodeB64(parts[0])
	if err != nil {
		return nil
	}
	payload, err := decodeB64(parts[1])
	if err != nil {
		return nil
	}

	var hdr struct {
		Alg string `json:"alg"`
		Typ string `json:"typ"`
	}
	var claims map[string]json.RawMessage

	// Ambos header e payload devem ser JSON válido — filtra falsos positivos
	// onde jwtPattern capturou base64 que não é JWT (ex: imagens, blobs).
	if errH := json.Unmarshal(header, &hdr); errH != nil {
		return nil
	}
	if errP := json.Unmarshal(payload, &claims); errP != nil {
		return nil
	}

	// Requer campo "alg" no header — sem ele provavelmente não é JWT real.
	if hdr.Alg == "" {
		return nil
	}

	var findings []Output
	preview := token
	if len(preview) > 40 {
		preview = preview[:40] + "..."
	}

	// alg:none — assinatura ignorada
	if strings.EqualFold(hdr.Alg, "none") || strings.EqualFold(hdr.Alg, "'none'") {
		findings = append(findings, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title: "JWT Algorithm None — Signature Bypass",
				Description: fmt.Sprintf(
					"JWT token uses alg=none (token: %s...). The signature is not verified, "+
						"allowing an attacker to forge tokens with arbitrary claims.",
					preview,
				),
				Severity:    "critical",
				Confidence:  "confirmed",
				Tags:        []string{"jwt", "alg-none", "auth-bypass"},
				Remediation: "Reject tokens with alg=none. Explicitly whitelist allowed algorithms server-side.",
			},
		})
	}

	// HS* — emite como informational apenas, não como finding de severidade média.
	// Confusion attack (RS→HS) requer evidências adicionais que um scan passivo não tem.
	// Emitir "medium/low" para todo HS256 gera muitos FPs em sistemas legítimos.
	alg := strings.ToUpper(hdr.Alg)
	if strings.HasPrefix(alg, "HS") {
		findings = append(findings, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title: "JWT Uses Symmetric Algorithm (" + hdr.Alg + ")",
				Description: fmt.Sprintf(
					"JWT uses %s (token: %s...). Verify that the server does not accept "+
						"both RSA and HMAC tokens, which would enable algorithm confusion attacks.",
					hdr.Alg, preview,
				),
				Severity:    "info",
				Confidence:  "low",
				Tags:        []string{"jwt", "algorithm", "auth"},
				Remediation: "Enforce a single algorithm server-side. If using RS256/ES256, reject HS256 tokens.",
			},
		})
	}

	// Sem exp — token eterno (apenas quando claims foi parseado com sucesso)
	if _, hasExp := claims["exp"]; !hasExp && len(claims) > 0 {
		findings = append(findings, Output{
			Type: OutputFinding,
			Finding: &RawFinding{
				Title: "JWT Without Expiration",
				Description: fmt.Sprintf(
					"JWT token (token: %s...) has no exp claim. The token never expires, "+
						"extending the window for replay attacks if compromised.",
					preview,
				),
				Severity:    "medium",
				Confidence:  "confirmed",
				Tags:        []string{"jwt", "no-expiry", "auth"},
				Remediation: "Set a short exp claim (e.g. 15m for access tokens, 7d for refresh tokens).",
			},
		})
	}

	// Dados sensíveis no payload
	for _, sk := range sensitiveKeys {
		if _, found := claims[sk]; found {
			findings = append(findings, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title: "Sensitive Data in JWT Payload",
					Description: fmt.Sprintf(
						"JWT payload contains field %q (token: %s...). "+
							"JWT payloads are base64-encoded, not encrypted — any party can decode them.",
						sk, preview,
					),
					Severity:    "high",
					Confidence:  "high",
					Tags:        []string{"jwt", "sensitive-data", "information-disclosure"},
					Remediation: "Remove sensitive fields from JWT payload. Use opaque tokens or JWE for sensitive data.",
				},
			})
			break // um finding por token é suficiente
		}
	}

	return findings
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		item := strings.TrimSpace(part)
		if item != "" {
			out = append(out, item)
		}
	}
	return out
}

// decodeB64 decodifica base64url sem padding.
func decodeB64(s string) ([]byte, error) {
	// base64url → base64 padrão
	s = strings.ReplaceAll(s, "-", "+")
	s = strings.ReplaceAll(s, "_", "/")
	switch len(s) % 4 {
	case 2:
		s += "=="
	case 3:
		s += "="
	}
	return base64.StdEncoding.DecodeString(s)
}
