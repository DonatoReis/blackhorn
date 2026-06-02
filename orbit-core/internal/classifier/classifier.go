package classifier

import (
	"net"
	"net/url"
	"regexp"
	"strings"
)

type TargetType string

const (
	TypeDomain       TargetType = "domain"
	TypeSubdomain    TargetType = "subdomain"
	TypeIP           TargetType = "ip"
	TypeIPRange      TargetType = "ip_range"
	TypeURL          TargetType = "url"
	TypeRepository   TargetType = "repository"
	TypeCloud        TargetType = "cloud"
	TypeOrganization TargetType = "organization"
)

type TargetProfile struct {
	RawInput        string     `json:"raw_input"`
	Type            TargetType `json:"type"`
	NormalizedValue string     `json:"normalized_value"`
	RootDomain      string     `json:"root_domain,omitempty"`
	IsWildcard      bool       `json:"is_wildcard"`
}

var (
	reDomain = regexp.MustCompile(`^([a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$`)
	reCIDR   = regexp.MustCompile(`^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/\d{1,2}$`)
	reGitHub = regexp.MustCompile(`^(https?://)?(github\.com|gitlab\.com)/[\w\-]+(/[\w\-]+)?`)
	reS3     = regexp.MustCompile(`\.s3\.amazonaws\.com$`)
	reASN    = regexp.MustCompile(`^AS\d+$`)
)

var commonTwoLevelPublicSuffixes = map[string]struct{}{
	"com.br": {}, "net.br": {}, "org.br": {}, "gov.br": {}, "edu.br": {}, "mil.br": {}, "jus.br": {},
	"adv.br": {}, "eng.br": {}, "med.br": {}, "art.br": {}, "blog.br": {}, "inf.br": {}, "tv.br": {},
	"co.uk": {}, "org.uk": {}, "ac.uk": {}, "gov.uk": {},
	"com.au": {}, "net.au": {}, "org.au": {},
	"com.mx": {}, "com.ar": {}, "com.co": {}, "com.pe": {},
	"co.jp": {}, "com.sg": {}, "com.tr": {}, "com.cn": {},
}

func apexDomain(host string) string {
	cleaned := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	parts := strings.Split(cleaned, ".")
	if len(parts) <= 2 {
		return cleaned
	}
	lastTwo := strings.Join(parts[len(parts)-2:], ".")
	if _, ok := commonTwoLevelPublicSuffixes[lastTwo]; ok && len(parts) >= 3 {
		return strings.Join(parts[len(parts)-3:], ".")
	}
	return lastTwo
}

func Classify(rawInput string) *TargetProfile {
	input := strings.TrimSpace(rawInput)
	if input == "" {
		return nil
	}

	// Remove trailing slash
	input = strings.TrimRight(input, "/")

	p := &TargetProfile{RawInput: rawInput}

	// Wildcard
	if strings.HasPrefix(input, "*.") {
		p.IsWildcard = true
		input = input[2:]
	}

	// URL
	if strings.HasPrefix(input, "http://") || strings.HasPrefix(input, "https://") {
		if u, err := url.Parse(input); err == nil {
			// GitHub/GitLab
			if strings.Contains(u.Host, "github.com") || strings.Contains(u.Host, "gitlab.com") {
				p.Type = TypeRepository
				p.NormalizedValue = strings.TrimPrefix(strings.TrimPrefix(u.Path, "/"), "")
				if p.NormalizedValue == "" {
					p.NormalizedValue = u.Host
				}
				return p
			}
			p.Type = TypeURL
			p.NormalizedValue = input
			p.RootDomain = u.Host
			return p
		}
	}

	// GitHub sem protocolo
	if reGitHub.MatchString(input) {
		p.Type = TypeRepository
		p.NormalizedValue = input
		return p
	}

	// ASN
	if reASN.MatchString(strings.ToUpper(input)) {
		p.Type = TypeOrganization
		p.NormalizedValue = strings.ToUpper(input)
		return p
	}

	// CIDR
	if reCIDR.MatchString(input) {
		p.Type = TypeIPRange
		p.NormalizedValue = input
		return p
	}

	// IP simples
	if ip := net.ParseIP(input); ip != nil {
		if ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
			return nil // não aceita IPs privados
		}
		p.Type = TypeIP
		p.NormalizedValue = ip.String()
		return p
	}

	// S3 bucket
	if reS3.MatchString(input) {
		p.Type = TypeCloud
		p.NormalizedValue = input
		return p
	}

	// Domínio
	cleaned := strings.ToLower(input)
	if reDomain.MatchString(cleaned) {
		apex := apexDomain(cleaned)
		if cleaned != apex {
			// subdomínio
			p.Type = TypeSubdomain
			p.RootDomain = apex
		} else {
			p.Type = TypeDomain
			p.RootDomain = apex
		}
		p.NormalizedValue = cleaned
		return p
	}

	// Fallback: tratar como organização (string livre)
	p.Type = TypeOrganization
	p.NormalizedValue = input
	return p
}
