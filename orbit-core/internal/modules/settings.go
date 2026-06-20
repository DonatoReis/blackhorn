package modules

import (
	"math"
	"strconv"
	"strings"

	"github.com/DonatoReis/blackhorn-modules/pkg/registry"
)

type ModuleOptionSchema struct {
	Key         string   `json:"key"`
	Label       string   `json:"label"`
	Type        string   `json:"type"`
	Flag        string   `json:"flag,omitempty"`
	Default     any      `json:"default"`
	Min         int      `json:"min,omitempty"`
	Max         int      `json:"max,omitempty"`
	Step        int      `json:"step,omitempty"`
	Choices     []string `json:"choices,omitempty"`
	Description string   `json:"description,omitempty"`
	Advanced    bool     `json:"advanced,omitempty"`
}

type ModuleSecretSchema struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	EnvVar      string `json:"env_var,omitempty"`
	Flag        string `json:"flag,omitempty"`
	Description string `json:"description,omitempty"`
	Required    bool   `json:"required,omitempty"`
	Advanced    bool   `json:"advanced,omitempty"`
}

type ModuleSettingsSchema struct {
	ModuleID string               `json:"module_id"`
	Options  []ModuleOptionSchema `json:"options"`
	Secrets  []ModuleSecretSchema `json:"secrets"`
}

type subfinderProviderDefinition struct {
	Name        string
	Label       string
	Description string
}

var subfinderProviderDefinitions = []subfinderProviderDefinition{
	{"binaryedge", "BinaryEdge API key", "Subfinder provider key. Multiple keys may be separated by comma or newline."},
	{"censys", "Censys ID:secret", "Composite Subfinder provider key in ID:SECRET format."},
	{"certspotter", "CertSpotter API key", "Subfinder provider key."},
	{"chaos", "ProjectDiscovery Chaos key", "Subfinder provider key for Chaos."},
	{"dnsdb", "DNSDB API key", "Subfinder provider key."},
	{"fofa", "FOFA email:key", "Composite Subfinder provider key in EMAIL:KEY format."},
	{"github", "GitHub token", "Subfinder provider token for GitHub code/search sources."},
	{"intelx", "Intelligence X host:key", "Composite Subfinder provider key in HOST:KEY format."},
	{"passivetotal", "PassiveTotal user:key", "Composite Subfinder provider key in USER:KEY format."},
	{"securitytrails", "SecurityTrails API key", "Subfinder provider key."},
	{"shodan", "Shodan API key", "Subfinder provider key."},
	{"virustotal", "VirusTotal API key", "Subfinder provider key."},
	{"zoomeyeapi", "ZoomEye host:key", "Composite Subfinder provider key in HOST:KEY format."},
	{"quake", "360 Quake API key", "Subfinder provider key."},
	{"whoisxmlapi", "WhoisXML API key", "Subfinder provider key."},
	{"bevigil", "BeVigil API key", "Subfinder provider key."},
	{"fullhunt", "FullHunt API key", "Subfinder provider key."},
	{"builtwith", "BuiltWith API key", "Subfinder provider key."},
	{"redhuntlabs", "RedHunt endpoint:token", "Composite Subfinder provider key in ENDPOINT:TOKEN format."},
	{"facebook", "Facebook app_id:secret", "Composite Subfinder provider key in APP_ID:APP_SECRET format."},
	{"hunter", "Hunter API key", "Subfinder provider key."},
	{"c99", "C99 API key", "Subfinder provider key."},
}

func ModuleSettingsSchemas() []ModuleSettingsSchema {
	schemas := []ModuleSettingsSchema{
		{
			ModuleID: "recon.subfinder",
			Options: []ModuleOptionSchema{
				boolOption("all_sources", "All sources", "-all", true, "Use every available passive source."),
				boolOption("recursive", "Recursive discovery", "-recursive", true, "Expand discovered hosts recursively."),
				intOption("timeout", "Source timeout", "-timeout", 30, 5, 120, 1, "Timeout per source in seconds."),
				intOption("threads", "Threads", "-t", 10, 1, 100, 1, "Concurrent resolver/source workers."),
				intOption("max_time", "Max runtime", "-max-time", 4, 1, 30, 1, "Maximum module runtime in minutes."),
				stringOption("provider_config_path", "Provider config path", "-pc", "", "Optional Subfinder provider config YAML path.", true),
			},
			Secrets: subfinderProviderSecrets(),
		},
		{
			ModuleID: "recon.simplerecon",
			Options: []ModuleOptionSchema{
				boolOption("brute_force", "Brute force", "--brute", false, "Enable bundled brute-force wordlist even outside aggressive profile."),
			},
		},
		{
			ModuleID: "recon.whois",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Command timeout", "", 45, 5, 180, 5, "WHOIS command timeout in seconds."),
			},
		},
		{
			ModuleID: "recon.dig",
			Options: []ModuleOptionSchema{
				boolOption("a", "A records", "", true, "Query IPv4 records."),
				boolOption("mx", "MX records", "", true, "Query mail exchanger records."),
				boolOption("ns", "NS records", "", true, "Query nameserver records."),
				boolOption("txt", "TXT records", "", true, "Query TXT/SPF/DMARC records."),
				boolOption("cname", "CNAME records", "", true, "Query CNAME records."),
				intOption("timeout", "Command timeout", "", 30, 5, 180, 5, "dig command timeout in seconds."),
			},
		},
		{
			ModuleID: "recon.openssl",
			Options: []ModuleOptionSchema{
				intOption("port", "TLS port", "-connect", 443, 1, 65535, 1, "TLS port used by openssl s_client."),
				intOption("timeout", "Command timeout", "", 20, 5, 180, 5, "OpenSSL command timeout in seconds."),
				boolOption("show_chain", "Show full chain", "-showcerts", false, "Include intermediate certificates in the raw command output."),
			},
		},
		{
			ModuleID: "recon.dnsx",
			Options: []ModuleOptionSchema{
				boolOption("a", "A records", "-a", true, "Resolve IPv4 records."),
				boolOption("aaaa", "AAAA records", "-aaaa", true, "Resolve IPv6 records."),
				boolOption("cname", "CNAME records", "-cname", true, "Collect CNAME chains."),
				boolOption("mx", "MX records", "-mx", true, "Collect mail exchanger records."),
				boolOption("ns", "NS records", "-ns", true, "Collect nameserver records."),
				boolOption("txt", "TXT records", "-txt", true, "Collect TXT records for SPF/DMARC checks."),
				intOption("threads", "Threads", "-t", 50, 1, 300, 1, "DNS resolver concurrency."),
				intOption("retry", "Retries", "-retry", 2, 0, 10, 1, "DNS query retries."),
				intOption("rate_limit", "Rate limit", "-rl", 200, 1, 2000, 1, "DNS queries per second."),
				intOption("wildcard_threshold", "Wildcard threshold", "-wildcard-threshold", 5, 1, 50, 1, "Shared-IP threshold for wildcard DNS detection."),
			},
		},
		{
			ModuleID: "web.httpx",
			Options: []ModuleOptionSchema{
				boolOption("follow_redirects", "Follow redirects", "-follow-redirects", true, "Follow HTTP redirects and report final URL."),
				boolOption("random_agent", "Random user agent", "-random-agent", true, "Randomize User-Agent between requests."),
				intOption("timeout", "Request timeout", "-timeout", 10, 2, 60, 1, "Request timeout in seconds."),
				intOption("rate_limit", "Rate limit", "-rate-limit", 50, 1, 1000, 1, "Requests per second for httpx."),
				intOption("threads", "Threads", "-threads", 25, 1, 200, 1, "Concurrent httpx workers."),
				intOption("retries", "Retries", "-retries", 1, 0, 10, 1, "Retries for unstable hosts."),
			},
		},
		{
			ModuleID: "scan.naabu",
			Options: []ModuleOptionSchema{
				intOption("top_ports", "Top ports", "-top-ports", 1000, 100, 10000, 100, "Number of common ports to scan."),
				intOption("rate", "Rate", "-rate", 300, 1, 5000, 1, "Packet/connect rate per second."),
				intOption("timeout_ms", "Port timeout", "-timeout", 3000, 500, 30000, 100, "Timeout per port in milliseconds."),
				intOption("command_timeout", "Command timeout", "", 180, 30, 600, 10, "Maximum Naabu runtime in seconds."),
				intOption("retries", "Retries", "-retries", 1, 0, 10, 1, "Retries per port."),
				boolOption("exclude_cdn", "Exclude CDN", "-exclude-cdn", true, "Skip CDN IPs where port scanning has low value."),
				choiceOption("scan_type", "Scan type", "-scan-type", "c", []string{"c", "s"}, "Connect scan or SYN scan."),
			},
		},
		{
			ModuleID: "web.katana",
			Options: []ModuleOptionSchema{
				intOption("depth", "Depth", "-d", 3, 1, 10, 1, "Crawl depth."),
				boolOption("javascript_crawl", "JavaScript crawl", "-jc", true, "Extract URLs from JavaScript."),
				boolOption("xhr_capture", "XHR capture", "-xhr", true, "Capture XHR/fetch calls."),
				choiceOption("known_files", "Known files", "-kf", "all", []string{"none", "all", "robotstxt", "sitemapxml"}, "Known files to request."),
				intOption("rate_limit", "Rate limit", "-rl", 50, 1, 1000, 1, "Requests per second for Katana."),
				intOption("concurrency", "Concurrency", "-c", 10, 1, 100, 1, "Crawler concurrency."),
				intOption("timeout", "Request timeout", "-timeout", 10, 2, 60, 1, "Request timeout in seconds."),
				boolOption("form_fill", "Form fill", "-aff", true, "Automatically fill and submit forms."),
				stringOption("excluded_extensions", "Excluded extensions", "-ef", "png,jpg,jpeg,gif,svg,ico,woff,woff2,ttf,css,mp4,mp3,avi,mov", "Comma-separated extensions ignored during crawl.", true),
				intOption("retry", "Retries", "-retry", 2, 0, 10, 1, "Retries for failed requests."),
			},
		},
		{
			ModuleID: "web.nuclei",
			Options: []ModuleOptionSchema{
				stringOption("severities", "Severities", "-s", "low,medium,high,critical", "Comma-separated severities.", false),
				stringOption("tags", "Tags", "-tags", "cve,misconfig,exposure,default-login,takeover,tech,panel", "Base template tags. Tech-specific tags are added automatically.", false),
				stringOption("exclude_tags", "Exclude tags", "-exclude-tags", "dos,intrusive", "Tags to exclude.", false),
				intOption("rate_limit", "Rate limit", "-rl", 50, 1, 1000, 1, "Requests per second for Nuclei."),
				intOption("batch_size", "Batch size", "-bs", 25, 1, 200, 1, "Targets batched per worker."),
				intOption("concurrency", "Concurrency", "-c", 10, 1, 200, 1, "Nuclei worker concurrency."),
				boolOption("update_templates", "Update templates", "-up", true, "Update templates before execution."),
				boolOption("follow_redirects", "Follow redirects", "-fr", true, "Follow redirects in HTTP templates."),
				intOption("timeout", "Request timeout", "-timeout", 15, 2, 120, 1, "Template request timeout in seconds."),
			},
		},
		{
			ModuleID: "web.arjun",
			Options: []ModuleOptionSchema{
				intOption("threads", "Threads", "-t", 5, 1, 100, 1, "Concurrent Arjun workers."),
				intOption("rate_limit", "Rate limit", "--rate-limit", 30, 1, 500, 1, "Requests per second."),
				intOption("command_timeout", "Command timeout", "", 120, 30, 600, 10, "Maximum Arjun runtime in seconds."),
				boolOption("stable", "Stable mode", "--stable", true, "Disable chunked encoding for better WAF compatibility."),
			},
		},
		{
			ModuleID: "web.paramspider",
			Options: []ModuleOptionSchema{
				boolOption("stream", "Stream output", "-s", true, "Stream URLs to stdout while processing."),
				stringOption("exclude_sources", "Exclude sources", "--exclude-sources", "waybackmachine", "Comma-separated ParamSpider sources to exclude.", false),
			},
		},
		{
			ModuleID: "web.uro",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Command timeout", "", 120, 10, 600, 10, "uro command timeout in seconds."),
				stringOption("whitelist_extensions", "Whitelist extensions", "-w", "", "Optional comma-separated extensions to keep, plus extensionless URLs.", true),
				stringOption("blacklist_extensions", "Blacklist extensions", "-b", "", "Optional comma-separated extensions to remove.", true),
				stringOption("filters", "Additional filters", "-f", "", "Optional comma-separated uro filters. Leave empty to use uro defaults.", true),
			},
		},
		{
			ModuleID: "web.unfurl",
			Options: []ModuleOptionSchema{
				boolOption("unique", "Unique output", "-u", false, "Ask unfurl to emit each extracted domain once."),
				boolOption("verbose", "Verbose parse errors", "-v", false, "Include unfurl URL parse errors in raw output."),
				intOption("timeout", "Command timeout", "", 60, 10, 300, 10, "unfurl command timeout in seconds."),
			},
		},
		{
			ModuleID: "web.httpx_validate",
			Options: []ModuleOptionSchema{
				boolOption("follow_redirects", "Follow redirects", "-follow-redirects", true, "Follow redirects while validating historical URLs."),
				intOption("timeout", "Request timeout", "-timeout", 8, 2, 60, 1, "Request timeout in seconds."),
				intOption("rate_limit", "Rate limit", "-rate-limit", 40, 1, 1000, 1, "Requests per second for validation pass."),
				intOption("threads", "Threads", "-threads", 20, 1, 200, 1, "Concurrent validation workers."),
				intOption("retries", "Retries", "-retries", 0, 0, 10, 1, "Retries for historical URLs."),
			},
		},
		{
			ModuleID: "web.whatweb",
			Options: []ModuleOptionSchema{
				intOption("max_threads", "Max threads", "--max-threads", 10, 1, 100, 1, "WhatWeb parallel workers."),
				intOption("open_timeout", "Open timeout", "--open-timeout", 10, 1, 60, 1, "Connection timeout in seconds."),
				intOption("read_timeout", "Read timeout", "--read-timeout", 10, 1, 60, 1, "Read timeout in seconds."),
			},
		},
		{
			ModuleID: "web.testssl",
			Options: []ModuleOptionSchema{
				boolOption("quiet", "Quiet", "--quiet", true, "Reduce progress output."),
				choiceOption("nodns", "DNS mode", "--nodns", "min", []string{"none", "min", "full"}, "DNS lookup mode used by testssl."),
				intOption("connect_timeout", "Connect timeout", "--connect-timeout", 10, 1, 120, 1, "TCP connection timeout in seconds."),
				intOption("openssl_timeout", "OpenSSL timeout", "--openssl-timeout", 10, 1, 120, 1, "OpenSSL command timeout in seconds."),
				boolOption("fast", "Fast mode", "--fast", true, "Skip slower low-value checks."),
			},
		},
		{
			ModuleID: "web.corsy",
			Options: []ModuleOptionSchema{
				intOption("threads", "Threads", "-t", 10, 1, 100, 1, "Concurrent CORS checks."),
				boolOption("quiet", "Quiet", "-q", true, "Reduce Corsy output noise."),
			},
		},
		{
			ModuleID: "web.dalfox",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "--timeout", 15, 2, 120, 1, "Request timeout in seconds."),
				intOption("delay_ms", "Delay", "--delay", 150, 0, 5000, 50, "Delay between requests in milliseconds."),
				intOption("workers", "Workers", "--worker", 5, 1, 100, 1, "Parallel XSS workers."),
				boolOption("skip_bav", "Skip BAV", "--skip-bav", true, "Skip blind audio/video checks."),
				boolOption("output_all", "Output all", "--output-all", true, "Emit every result class in JSON output."),
			},
		},
		{
			ModuleID: "web.kxss",
			Options: []ModuleOptionSchema{
				intOption("workers", "Workers", "-c", 10, 1, 100, 1, "Parallel reflection checks."),
			},
		},
		{
			ModuleID: "web.wpscan",
			Options: []ModuleOptionSchema{
				stringOption("enumerate", "Enumerate", "-e", "vp,vt,tt,cb,dbe,u,m", "WPScan enumeration modes.", false),
				choiceOption("plugins_detection", "Plugins detection", "--plugins-detection", "passive", []string{"passive", "mixed", "aggressive"}, "Plugin detection strategy."),
				boolOption("no_update", "No update", "--no-update", true, "Skip WPScan update check."),
				boolOption("disable_tls_checks", "Disable TLS checks", "--disable-tls-checks", true, "Ignore certificate validation errors."),
			},
			Secrets: []ModuleSecretSchema{
				{Key: "api_token", Label: "WPScan API token", Flag: "--api-token", Description: "Enables WPScan vulnerability database checks."},
			},
		},
		{
			ModuleID: "secret.trufflehog",
			Options: []ModuleOptionSchema{
				intOption("concurrency", "Concurrency", "--concurrency", 4, 1, 64, 1, "Repository or organization scan concurrency."),
				boolOption("only_verified", "Only verified", "--only-verified", true, "Only report verified secrets."),
				boolOption("no_update", "No update", "--no-update", true, "Skip update checks."),
			},
			Secrets: []ModuleSecretSchema{
				{Key: "github_token", Label: "GitHub token", Flag: "--token", Description: "Used when scanning GitHub organizations."},
			},
		},
		{
			ModuleID: "secret.gitleaks",
			Options: []ModuleOptionSchema{
				intOption("redact_percent", "Redact percent", "--redact", 100, 0, 100, 5, "Percent of detected secret value redacted by gitleaks. 0 disables the flag."),
				intOption("max_target_mb", "Max target MB", "--max-target-megabytes", 0, 0, 1024, 1, "Maximum target file size in MB. 0 uses gitleaks default."),
			},
		},
		{
			ModuleID: "web.waybackurls",
			Secrets: []ModuleSecretSchema{
				{Key: "vt_api_key", Label: "VirusTotal API key", EnvVar: "VT_API_KEY", Description: "Used by waybackurls for VirusTotal URL history."},
			},
		},
		{
			ModuleID: "recon.takeover",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Probe timeout", "", 8, 2, 60, 1, "HTTP probe timeout in seconds."),
				intOption("max_candidates", "Max candidates", "", 100, 1, 1000, 1, "Maximum takeover candidates to probe."),
				boolOption("probe_https", "Probe HTTPS", "", true, "Probe candidate over HTTPS."),
				boolOption("probe_http", "Probe HTTP", "", true, "Fallback to HTTP when HTTPS fails."),
			},
		},
		{
			ModuleID: "web.sensitive",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "", 8, 2, 60, 1, "Request timeout in seconds."),
				intOption("max_hosts", "Max hosts", "", 10, 1, 200, 1, "Maximum host roots to test."),
				boolOption("include_low", "Include low severity", "", true, "Include low severity exposure probes."),
			},
		},
		{
			ModuleID: "web.graphql",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "", 10, 2, 60, 1, "Request timeout in seconds."),
				intOption("max_hosts", "Max hosts", "", 10, 1, 200, 1, "Maximum host roots to test."),
				boolOption("test_cors", "Test CORS", "", true, "Check credentialed CORS reflection on GraphQL endpoints."),
			},
		},
		{
			ModuleID: "web.openredirect",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "", 8, 2, 60, 1, "Request timeout in seconds."),
				intOption("max_hosts", "Max hosts", "", 15, 1, 200, 1, "Maximum host roots to probe."),
				stringOption("payload_url", "Payload URL", "", "https://evil-openredirect-test.blackhorn", "Controlled URL used as redirect payload.", true),
			},
		},
		{
			ModuleID: "web.ssti",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "", 10, 2, 60, 1, "Request timeout in seconds."),
				intOption("max_urls", "Max URLs", "", 40, 1, 500, 1, "Maximum parameterized URLs to test."),
				intOption("max_body_kb", "Max body KB", "", 4, 1, 128, 1, "Response body bytes inspected per request, in KB."),
			},
		},
		{
			ModuleID: "web.verbtamper",
			Options: []ModuleOptionSchema{
				intOption("timeout", "Request timeout", "", 10, 2, 60, 1, "Request timeout in seconds."),
				intOption("max_urls", "Max URLs", "", 30, 1, 500, 1, "Maximum representative endpoints to test."),
				boolOption("test_destructive", "Test destructive verbs", "", true, "Test PUT, DELETE and PATCH method handling."),
				boolOption("test_trace", "Test TRACE", "", true, "Check whether TRACE is enabled."),
			},
		},
		{
			ModuleID: "web.jwtaudit",
			Options: []ModuleOptionSchema{
				intOption("max_tokens", "Max tokens", "", 100, 1, 1000, 1, "Maximum unique JWTs to analyze."),
				stringOption("sensitive_keys", "Sensitive keys", "", "password,passwd,secret,key,private,token,api_key,apikey", "Comma-separated JWT claim names treated as sensitive.", true),
			},
		},
	}
	return append(schemas, nativeModuleSettingsSchemas()...)
}

func nativeModuleSettingsSchemas() []ModuleSettingsSchema {
	metas := registry.All()
	schemas := make([]ModuleSettingsSchema, 0, len(metas))
	for _, meta := range metas {
		gates := make(map[string]struct{}, len(meta.Gates))
		for _, gate := range meta.Gates {
			gates[string(gate)] = struct{}{}
		}
		options := make([]ModuleOptionSchema, 0, len(meta.Options))
		for _, option := range meta.Options {
			if _, isGate := gates[option.Key]; isGate {
				continue
			}
			options = append(options, nativeOptionSchema(option))
		}
		secrets := make([]ModuleSecretSchema, 0, len(meta.Gates))
		for _, gate := range meta.Gates {
			key := string(gate)
			secrets = append(secrets, ModuleSecretSchema{
				Key:         key,
				Label:       humanizeSettingsKey(key),
				Description: "Set to true only after the required authorization or consent is confirmed.",
				Required:    true,
			})
		}
		schemas = append(schemas, ModuleSettingsSchema{
			ModuleID: "bh." + meta.Name,
			Options:  options,
			Secrets:  secrets,
		})
	}
	return schemas
}

func nativeOptionSchema(option registry.Option) ModuleOptionSchema {
	label := humanizeSettingsKey(option.Key)
	switch strings.ToLower(strings.TrimSpace(option.Default)) {
	case "true":
		return boolOption(option.Key, label, "", true, option.Hint)
	case "false":
		return boolOption(option.Key, label, "", false, option.Hint)
	}
	if value, err := strconv.Atoi(strings.TrimSpace(option.Default)); err == nil {
		return intOption(option.Key, label, "", value, 0, 0, 1, option.Hint)
	}
	return stringOption(option.Key, label, "", option.Default, option.Hint, false)
}

func humanizeSettingsKey(value string) string {
	words := strings.Fields(strings.NewReplacer("_", " ", "-", " ").Replace(strings.TrimSpace(value)))
	for i, word := range words {
		if word == "" {
			continue
		}
		words[i] = strings.ToUpper(word[:1]) + word[1:]
	}
	return strings.Join(words, " ")
}

func subfinderProviderSecrets() []ModuleSecretSchema {
	secrets := make([]ModuleSecretSchema, 0, len(subfinderProviderDefinitions))
	for _, provider := range subfinderProviderDefinitions {
		secrets = append(secrets, ModuleSecretSchema{
			Key:         "provider_" + provider.Name,
			Label:       provider.Label,
			Description: provider.Description,
			Advanced:    true,
		})
	}
	return secrets
}

func boolOption(key, label, flag string, defaultValue bool, description string) ModuleOptionSchema {
	return ModuleOptionSchema{Key: key, Label: label, Type: "boolean", Flag: flag, Default: defaultValue, Description: description}
}

func intOption(key, label, flag string, defaultValue, min, max, step int, description string) ModuleOptionSchema {
	return ModuleOptionSchema{Key: key, Label: label, Type: "integer", Flag: flag, Default: defaultValue, Min: min, Max: max, Step: step, Description: description}
}

func stringOption(key, label, flag, defaultValue, description string, advanced bool) ModuleOptionSchema {
	return ModuleOptionSchema{Key: key, Label: label, Type: "string", Flag: flag, Default: defaultValue, Description: description, Advanced: advanced}
}

func choiceOption(key, label, flag, defaultValue string, choices []string, description string) ModuleOptionSchema {
	return ModuleOptionSchema{Key: key, Label: label, Type: "choice", Flag: flag, Default: defaultValue, Choices: choices, Description: description}
}

func optionBool(ctx *ScanContext, moduleID, key string, fallback bool) bool {
	value, ok := moduleOption(ctx, moduleID, key)
	if !ok {
		return fallback
	}
	switch v := value.(type) {
	case bool:
		return v
	case string:
		parsed, err := strconv.ParseBool(strings.TrimSpace(v))
		if err == nil {
			return parsed
		}
	case float64:
		return v != 0
	case int:
		return v != 0
	}
	return fallback
}

func optionInt(ctx *ScanContext, moduleID, key string, fallback, minValue, maxValue int) int {
	value, ok := moduleOption(ctx, moduleID, key)
	if !ok {
		return fallback
	}
	var n int
	switch v := value.(type) {
	case int:
		n = v
	case int64:
		n = int(v)
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return fallback
		}
		n = int(v)
	case string:
		parsed, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			return fallback
		}
		n = parsed
	default:
		return fallback
	}
	if minValue > 0 && n < minValue {
		return minValue
	}
	if maxValue > 0 && n > maxValue {
		return maxValue
	}
	return n
}

func optionString(ctx *ScanContext, moduleID, key, fallback string) string {
	value, ok := moduleOption(ctx, moduleID, key)
	if !ok {
		return fallback
	}
	switch v := value.(type) {
	case string:
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	case bool:
		return strconv.FormatBool(v)
	case float64:
		if !math.IsNaN(v) && !math.IsInf(v, 0) {
			return strconv.Itoa(int(v))
		}
	case int:
		return strconv.Itoa(v)
	}
	return fallback
}

func secretString(ctx *ScanContext, moduleID, key string) string {
	if ctx == nil || ctx.ModuleSecrets == nil {
		return ""
	}
	secrets := ctx.ModuleSecrets[moduleID]
	if secrets == nil {
		return ""
	}
	return strings.TrimSpace(secrets[key])
}

func moduleOption(ctx *ScanContext, moduleID, key string) (any, bool) {
	if ctx == nil || ctx.ModuleOptions == nil {
		return nil, false
	}
	options := ctx.ModuleOptions[moduleID]
	if options == nil {
		return nil, false
	}
	value, ok := options[key]
	return value, ok
}

func moduleOptionUnset(ctx *ScanContext, moduleID, key string) bool {
	_, ok := moduleOption(ctx, moduleID, key)
	return !ok
}
