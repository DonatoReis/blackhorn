package modules

import (
	"strconv"
	"strings"
	"time"
)

// OpensslModule extrai informações do certificado TLS via openssl s_client.
// Invocação: openssl s_client -connect <host>:443 -servername <host> </dev/null
// Saída: texto plano — extrai subject, issuer, SANs (todos) e datas de validade.
type OpensslModule struct{}

func (m *OpensslModule) ID() string           { return "recon.openssl" }
func (m *OpensslModule) Name() string         { return "openssl" }
func (m *OpensslModule) BinaryName() string   { return "openssl" }
func (m *OpensslModule) Intensity() Intensity { return IntensityPassive }

func (m *OpensslModule) Preconditions() []ContextKey { return []ContextKey{KeyRootDomain} }
func (m *OpensslModule) Produces() []ContextKey      { return []ContextKey{KeyCertificates, KeySubdomains} }

func (m *OpensslModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	host := ctx.RootDomain
	moduleID := m.ID()
	port := optionInt(ctx, moduleID, "port", 443, 1, 65535)
	args := []string{
		"s_client",
		"-connect", host + ":" + strconv.Itoa(port),
		"-servername", host, // SNI: necessário para hosts com múltiplos certificados
	}
	if optionBool(ctx, moduleID, "show_chain", false) {
		args = append(args, "-showcerts")
	}
	return &Command{
		Binary:        "openssl",
		Args:          args,
		ForceStdinEOF: true,
		Timeout:       time.Duration(optionInt(ctx, moduleID, "timeout", 20, 5, 180)) * time.Second,
	}, nil
}

// ParseLine extrai campos relevantes do certificado.
// Bug anterior: SANs múltiplos na mesma linha eram descartados com return no loop.
// Agora emite cada SAN como output separado iterando todos os campos.
func (m *OpensslModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	lower := strings.ToLower(line)

	// Subject / Issuer — metadados do certificado
	if strings.HasPrefix(lower, "subject=") || strings.HasPrefix(lower, "issuer=") {
		return &Output{
			Type:       OutputAsset,
			AssetType:  "certificate",
			Value:      line,
			Properties: map[string]any{"source": "openssl"},
		}, nil
	}

	// Datas de validade
	if strings.HasPrefix(lower, "notbefore") || strings.HasPrefix(lower, "notafter") {
		return &Output{
			Type:       OutputAsset,
			AssetType:  "certificate",
			Value:      line,
			Properties: map[string]any{"source": "openssl"},
		}, nil
	}

	// SANs: "DNS:api.acme.com, DNS:*.acme.com, IP:1.2.3.4"
	// Processa TODOS os campos — o ParseLine só pode retornar um Output por vez,
	// então emite o primeiro SAN aqui. Os demais são emitidos via OnComplete
	// usando o buffer RawOutput acumulado pelo runner.
	if strings.Contains(lower, "dns:") {
		parts := strings.Split(line, ",")
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if !strings.HasPrefix(strings.ToLower(p), "dns:") {
				continue
			}
			san := strings.TrimSpace(p[4:])
			san = strings.TrimPrefix(san, "*.")
			san = strings.ToLower(san)
			if san == "" {
				continue
			}
			// Retorna o primeiro SAN encontrado; OnComplete processa o restante
			// via RawOutput que o runner armazena
			return &Output{
				Type:       OutputAsset,
				AssetType:  "subdomain",
				Value:      san,
				Properties: map[string]any{"source": "openssl_san"},
			}, nil
		}
	}

	return nil, nil
}

// OnComplete processa SANs restantes na saída completa acumulada pelo runner.
// Garante que TODOS os SANs são emitidos, não apenas o primeiro por linha.
func (m *OpensslModule) OnComplete(ctx *ScanContext, outputs []Output) []Output {
	raw := ctx.RawOutput
	if raw == "" {
		return nil
	}

	// Coleta SANs já emitidos via ParseLine para evitar duplicatas
	seen := make(map[string]bool, len(outputs))
	for _, o := range outputs {
		if o.AssetType == "subdomain" {
			seen[o.Value] = true
		}
	}

	var extra []Output
	for _, line := range strings.Split(raw, "\n") {
		lower := strings.ToLower(line)
		if !strings.Contains(lower, "dns:") {
			continue
		}
		parts := strings.Split(line, ",")
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if !strings.HasPrefix(strings.ToLower(p), "dns:") {
				continue
			}
			san := strings.TrimSpace(p[4:])
			san = strings.TrimPrefix(san, "*.")
			san = strings.ToLower(san)
			if san == "" || seen[san] {
				continue
			}
			seen[san] = true
			extra = append(extra, Output{
				Type:       OutputAsset,
				AssetType:  "subdomain",
				Value:      san,
				Properties: map[string]any{"source": "openssl_san"},
			})
		}
	}
	return extra
}

func (m *OpensslModule) RetainRawOutput() bool { return true }
