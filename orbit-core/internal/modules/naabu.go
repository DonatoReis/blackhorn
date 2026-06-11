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

// sensitivePortEntry descreve uma porta sensível e seu impacto.
type sensitivePortEntry struct {
	service     string
	severity    string
	desc        string
	remediation string
}

// sensitivePorts são portas que expõem serviços críticos publicamente.
// SSH (22) removido — é esperado em servidores e gera ruído sem valor em recon.
// SMTP (25) mantido apenas como "low" — relays abertos são o problema real, não a porta.
var sensitivePorts = map[int]sensitivePortEntry{
	21:    {"FTP", "high", "FTP is unencrypted and may allow anonymous access or credential interception.", "Disable FTP and use SFTP/SCP instead. If FTP is required, enforce TLS and disable anonymous access."},
	23:    {"Telnet", "critical", "Telnet transmits credentials and session data in cleartext.", "Disable Telnet immediately and replace with SSH."},
	25:    {"SMTP", "low", "SMTP is publicly accessible. Open relays allow email spoofing and spam abuse.", "Configure SMTP relay restrictions. Only allow authenticated and authorized hosts to relay email."},
	110:   {"POP3", "medium", "POP3 is accessible without TLS. Credentials may be transmitted in cleartext.", "Enforce POP3S (port 995) or disable POP3 and use IMAP with TLS instead."},
	143:   {"IMAP", "medium", "IMAP is accessible without TLS. Credentials may be transmitted in cleartext.", "Enforce IMAPS (port 993) or require STARTTLS for all IMAP connections."},
	445:   {"SMB", "high", "SMB is publicly accessible. Vulnerable to EternalBlue and other critical exploits.", "Block SMB at the network perimeter. SMB should never be exposed to the internet."},
	1433:  {"MSSQL", "critical", "Microsoft SQL Server is directly accessible from the internet.", "Restrict MSSQL access to application servers only. Use network-level controls (firewall, VPC, security groups)."},
	1521:  {"Oracle DB", "critical", "Oracle Database listener is directly accessible from the internet.", "Restrict Oracle listener to internal network. Never expose database ports to the internet."},
	3306:  {"MySQL", "critical", "MySQL is directly accessible from the internet.", "Bind MySQL to localhost or internal network only. Use application-layer access controls."},
	3389:  {"RDP", "high", "Remote Desktop Protocol is publicly accessible. High risk of credential brute-force and ransomware.", "Restrict RDP access via VPN or IP allowlist. Enforce MFA for all RDP sessions."},
	5432:  {"PostgreSQL", "critical", "PostgreSQL is directly accessible from the internet.", "Bind PostgreSQL to internal interfaces only. Use network-level access controls."},
	5900:  {"VNC", "high", "VNC is publicly accessible. VNC is often unencrypted and easy to brute-force.", "Disable VNC or restrict to VPN/allowlisted IPs only. Enforce password authentication and TLS."},
	6379:  {"Redis", "critical", "Redis is publicly accessible. Redis is unauthenticated by default and allows code execution.", "Bind Redis to localhost or internal network. Enable authentication with a strong password (requirepass)."},
	9200:  {"Elasticsearch", "critical", "Elasticsearch HTTP API is publicly accessible. Data may be readable without authentication.", "Restrict Elasticsearch to internal network. Enable X-Pack security and authentication."},
	27017: {"MongoDB", "critical", "MongoDB is directly accessible from the internet. Often unauthenticated by default.", "Bind MongoDB to localhost or internal network. Enable authentication (--auth flag)."},
	5984:  {"CouchDB", "high", "CouchDB HTTP API is publicly accessible.", "Restrict CouchDB to internal network. Enable admin authentication."},
	7001:  {"WebLogic", "high", "Oracle WebLogic admin port is publicly accessible.", "Restrict WebLogic admin port to internal management network only."},
	8161:  {"ActiveMQ", "high", "ActiveMQ web console is publicly accessible.", "Restrict ActiveMQ admin console to internal network only."},
	9042:  {"Cassandra", "critical", "Cassandra native transport is publicly accessible.", "Restrict Cassandra to internal network. Enable authentication."},
}

func (m *NaabuModule) ID() string         { return "scan.naabu" }
func (m *NaabuModule) Name() string       { return "naabu" }
func (m *NaabuModule) BinaryName() string { return "naabu" }

// SafeActive: naabu usa TCP connect scan (não SYN raw) no modo padrão — não requer root
// e é seguro o suficiente para perfis safe_active. O scan SYN (requer root) só é ativado
// no perfil aggressive via -s flag abaixo.
func (m *NaabuModule) Intensity() Intensity { return IntensitySafeActive }

func (m *NaabuModule) Preconditions() []ContextKey { return []ContextKey{KeySubdomains} }

// Produces inclui KeyWebEndpoints: portas 80/443/8080 etc. alimentam httpx diretamente.
func (m *NaabuModule) Produces() []ContextKey { return []ContextKey{KeyPorts, KeyWebEndpoints} }

func (m *NaabuModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	scanType := optionString(ctx, moduleID, "scan_type", "c")
	if ctx != nil && ctx.Profile == "aggressive" && moduleOptionUnset(ctx, moduleID, "scan_type") {
		scanType = "s"
	}
	args := []string{
		"-json", "-silent",
		"-top-ports", fmt.Sprint(optionInt(ctx, moduleID, "top_ports", 1000, 100, 10000)),
		"-rate", fmt.Sprint(optionInt(ctx, moduleID, "rate", rateLimitValue(ctx, 300), 1, 5000)),
		"-timeout", fmt.Sprint(optionInt(ctx, moduleID, "timeout_ms", 3000, 500, 30000)),
		"-retries", fmt.Sprint(optionInt(ctx, moduleID, "retries", 1, 0, 10)),
		"-exclude-ports", "0",
		"-scan-type", scanType,
	}
	if optionBool(ctx, moduleID, "exclude_cdn", true) {
		args = append(args, "-exclude-cdn")
	}
	return &Command{
		Binary:       "naabu",
		Args:         args,
		Timeout:      time.Duration(optionInt(ctx, moduleID, "command_timeout", 180, 30, 600)) * time.Second,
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

		// Findings para portas sensíveis publicamente acessíveis.
		// Confidence "confirmed" — naabu faz TCP connect, então a porta está definitivamente aberta.
		if info, ok := sensitivePorts[port]; ok {
			extra = append(extra, Output{
				Type: OutputFinding,
				Finding: &RawFinding{
					Title:       fmt.Sprintf("%s Publicly Accessible (port %d)", info.service, port),
					Description: info.desc,
					Severity:    info.severity,
					Host:        fmt.Sprintf("%s:%d", host, port),
					Confidence:  "confirmed",
					Remediation: info.remediation,
					Tags:        []string{"exposure", "port", strings.ToLower(info.service)},
				},
			})
		}
	}
	return extra
}
