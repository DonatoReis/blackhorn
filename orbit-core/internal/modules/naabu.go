package modules

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

type NaabuModule struct{}

type naabuLine struct {
	IP       string `json:"ip"`
	Port     int    `json:"port"`
	Host     string `json:"host"`
	Protocol string `json:"protocol"` // "tcp" ou "udp"
}

// webPorts marca portas que expõem serviços HTTP/S — alimentam httpx no stage seguinte.
var webPorts = map[int]bool{
	80: true, 443: true, 8080: true, 8443: true,
	8000: true, 8008: true, 8888: true, 9443: true,
	3000: true, 4443: true, 5000: true, 7443: true,
}

// sensitivePorts são portas que expõem serviços críticos publicamente.
var sensitivePorts = map[int]struct {
	service  string
	severity string
	desc     string
}{
	21:    {"FTP", "high", "FTP is unencrypted and may allow anonymous access or credential interception."},
	22:    {"SSH", "info", "SSH is publicly accessible. Verify brute-force protection and key-only auth."},
	23:    {"Telnet", "critical", "Telnet transmits data in cleartext including credentials."},
	25:    {"SMTP", "medium", "SMTP is publicly accessible. Verify relay restrictions."},
	445:   {"SMB", "high", "SMB publicly accessible. High risk of exploitation (EternalBlue, etc)."},
	1433:  {"MSSQL", "critical", "Microsoft SQL Server is publicly accessible."},
	1521:  {"Oracle DB", "critical", "Oracle Database is publicly accessible."},
	3306:  {"MySQL", "critical", "MySQL is publicly accessible."},
	3389:  {"RDP", "high", "Remote Desktop Protocol is publicly accessible."},
	5432:  {"PostgreSQL", "critical", "PostgreSQL is publicly accessible."},
	5900:  {"VNC", "high", "VNC is publicly accessible. Often unencrypted."},
	6379:  {"Redis", "critical", "Redis is publicly accessible. Often unauthenticated by default."},
	9200:  {"Elasticsearch", "critical", "Elasticsearch is publicly accessible. Often unauthenticated."},
	27017: {"MongoDB", "critical", "MongoDB is publicly accessible. Often unauthenticated."},
}

func (m *NaabuModule) ID() string           { return "scan.naabu" }
func (m *NaabuModule) Name() string         { return "naabu" }
func (m *NaabuModule) BinaryName() string   { return "naabu" }
// SafeActive: naabu usa TCP connect scan (não SYN raw) no modo padrão — não requer root
// e é seguro o suficiente para perfis safe_active. O scan SYN (requer root) só é ativado
// no perfil aggressive via -s flag abaixo.
func (m *NaabuModule) Intensity() Intensity { return IntensitySafeActive }

func (m *NaabuModule) Preconditions() []ContextKey { return []ContextKey{KeySubdomains} }

// Produces inclui KeyWebEndpoints: portas 80/443/8080 etc. alimentam httpx diretamente.
func (m *NaabuModule) Produces() []ContextKey { return []ContextKey{KeyPorts, KeyWebEndpoints} }

func (m *NaabuModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	args := []string{
		"-json", "-silent",
		"-top-ports", "1000",
		"-rate", rateLimitArg(ctx, 300),
		"-timeout", "3000",     // timeout por porta em ms (era 800ms — muito baixo para RTT ≥100ms)
		"-retries", "1",
		"-exclude-ports", "0",
		"-exclude-cdn",         // CDN IPs roteiam para infra compartilhada — escanear portas não tem valor
		"-scan-type", "c",      // connect scan (padrão, sem root) — funciona em todos os ambientes
	}
	// Perfil aggressive → SYN scan (mais rápido, requer root/setcap)
	if ctx != nil && ctx.Profile == "aggressive" {
		for i, a := range args {
			if a == "c" {
				args[i] = "s"
				break
			}
		}
	}
	return &Command{
		Binary:       "naabu",
		Args:         args,
		Timeout:      8 * time.Minute,
		RateLimitKey: ctx.RootDomain,
	}, nil
}

func (m *NaabuModule) ParseLine(line string) (*Output, error) {
	if line == "" {
		return nil, nil
	}
	var nl naabuLine
	if err := json.Unmarshal([]byte(line), &nl); err != nil {
		return nil, nil
	}
	host := nl.Host
	if host == "" {
		host = nl.IP
	}
	protocol := nl.Protocol
	if protocol == "" {
		protocol = "tcp"
	}
	return &Output{
		Type:      OutputAsset,
		AssetType: "port",
		Value:     fmt.Sprintf("%s:%d", host, nl.Port),
		Properties: map[string]any{
			"ip":       nl.IP,
			"host":     host,
			"port":     nl.Port,
			"protocol": protocol,
		},
	}, nil
}

// OnComplete emite web endpoints e findings para portas sensíveis descobertas.
func (m *NaabuModule) OnComplete(_ *ScanContext, outputs []Output) []Output {
	var extra []Output
	for _, o := range outputs {
		if o.AssetType != "port" {
			continue
		}
		port, ok := o.Properties["port"].(int)
		if !ok {
			continue
		}
		host, _ := o.Properties["host"].(string)
		if host == "" {
			continue
		}

		// Web endpoints para httpx
		if webPorts[port] {
			scheme := "http"
			if port == 443 || port == 8443 || port == 9443 || port == 4443 || port == 7443 {
				scheme = "https"
			}
			var u string
			if port == 80 || port == 443 {
				u = fmt.Sprintf("%s://%s", scheme, host)
			} else {
				u = fmt.Sprintf("%s://%s:%d", scheme, host, port)
			}
			extra = append(extra, Output{
				Type:      OutputURL,
				AssetType: "url",
				Value:     u,
				Properties: map[string]any{
					"source": "naabu_web",
					"port":   port,
					"host":   host,
				},
			})
		}

		// Findings para portas sensíveis publicamente acessíveis
		if info, ok := sensitivePorts[port]; ok {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       fmt.Sprintf("%s Publicly Accessible (port %d)", info.service, port),
					Description: info.desc,
					Severity:    info.severity,
					Host:        fmt.Sprintf("%s:%d", host, port),
					Confidence:  "high",
					Tags:        []string{"exposure", "port", strings.ToLower(info.service)},
				},
			})
		}
	}
	return extra
}
