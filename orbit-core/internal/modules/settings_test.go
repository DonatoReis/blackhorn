package modules

import (
	"os"
	"slices"
	"strings"
	"testing"
)

func TestModuleSettingsOverrideHttpxArgs(t *testing.T) {
	cmd, err := (&HttpxModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleOptions: map[string]map[string]any{
			"web.httpx": {
				"threads":          77,
				"rate_limit":       123,
				"timeout":          22,
				"retries":          3,
				"follow_redirects": false,
				"random_agent":     false,
			},
		},
	})
	if err != nil {
		t.Fatalf("BuildCommand: %v", err)
	}
	assertFlagValue(t, cmd.Args, "-threads", "77")
	assertFlagValue(t, cmd.Args, "-rate-limit", "123")
	assertFlagValue(t, cmd.Args, "-timeout", "22")
	assertFlagValue(t, cmd.Args, "-retries", "3")
	if slices.Contains(cmd.Args, "-follow-redirects") {
		t.Fatalf("unexpected -follow-redirects in args: %v", cmd.Args)
	}
	if slices.Contains(cmd.Args, "-random-agent") {
		t.Fatalf("unexpected -random-agent in args: %v", cmd.Args)
	}
}

func TestModuleSettingsOverrideValidationAndKxssArgs(t *testing.T) {
	validate, err := (&HttpxValidateModule{}).BuildCommand(&ScanContext{
		RootDomain:      "example.com",
		GlobalRateLimit: 99,
		ModuleOptions: map[string]map[string]any{
			"web.httpx_validate": {
				"follow_redirects": false,
				"timeout":          12,
				"rate_limit":       77,
				"threads":          33,
				"retries":          2,
			},
		},
	})
	if err != nil {
		t.Fatalf("httpx_validate BuildCommand: %v", err)
	}
	if slices.Contains(validate.Args, "-follow-redirects") {
		t.Fatalf("unexpected -follow-redirects in args: %v", validate.Args)
	}
	assertFlagValue(t, validate.Args, "-timeout", "12")
	assertFlagValue(t, validate.Args, "-rate-limit", "77")
	assertFlagValue(t, validate.Args, "-threads", "33")
	assertFlagValue(t, validate.Args, "-retries", "2")

	kxss, err := (&KxssModule{}).BuildCommand(&ScanContext{
		ModuleOptions: map[string]map[string]any{
			"web.kxss": {"workers": 44},
		},
	})
	if err != nil {
		t.Fatalf("kxss BuildCommand: %v", err)
	}
	assertFlagValue(t, kxss.Args, "-c", "44")
}

func TestModuleSettingsOverrideTransformArgs(t *testing.T) {
	uro, err := (&UroModule{}).BuildCommand(&ScanContext{
		ModuleOptions: map[string]map[string]any{
			"web.uro": {
				"timeout":              180,
				"whitelist_extensions": "php,aspx",
				"blacklist_extensions": "jpg png",
				"filters":              "hasparams",
			},
		},
	})
	if err != nil {
		t.Fatalf("uro BuildCommand: %v", err)
	}
	assertFlagValue(t, uro.Args, "-w", "php")
	if !slices.Contains(uro.Args, "aspx") {
		t.Fatalf("uro args missing second whitelist value: %v", uro.Args)
	}
	assertFlagValue(t, uro.Args, "-b", "jpg")
	if !slices.Contains(uro.Args, "png") {
		t.Fatalf("uro args missing second blacklist value: %v", uro.Args)
	}
	assertFlagValue(t, uro.Args, "-f", "hasparams")

	unfurl, err := (&UnfurlModule{}).BuildCommand(&ScanContext{
		ModuleOptions: map[string]map[string]any{
			"web.unfurl": {
				"unique":  true,
				"verbose": true,
				"timeout": 90,
			},
		},
	})
	if err != nil {
		t.Fatalf("unfurl BuildCommand: %v", err)
	}
	for _, want := range []string{"-u", "-v", "domains"} {
		if !slices.Contains(unfurl.Args, want) {
			t.Fatalf("unfurl args missing %s: %v", want, unfurl.Args)
		}
	}
}

func TestModuleSettingsOverrideReconArgs(t *testing.T) {
	openssl, err := (&OpensslModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleOptions: map[string]map[string]any{
			"recon.openssl": {
				"port":       8443,
				"timeout":    55,
				"show_chain": true,
			},
		},
	})
	if err != nil {
		t.Fatalf("openssl BuildCommand: %v", err)
	}
	assertFlagValue(t, openssl.Args, "-connect", "example.com:8443")
	if !slices.Contains(openssl.Args, "-showcerts") {
		t.Fatalf("openssl args missing -showcerts: %v", openssl.Args)
	}

	dig, err := (&DigModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleOptions: map[string]map[string]any{
			"recon.dig": {
				"a":     false,
				"mx":    false,
				"ns":    true,
				"txt":   false,
				"cname": false,
			},
		},
	})
	if err != nil {
		t.Fatalf("dig BuildCommand: %v", err)
	}
	if !slices.Contains(dig.Args, "NS") || slices.Contains(dig.Args, "MX") || slices.Contains(dig.Args, "TXT") {
		t.Fatalf("dig args = %v, want only NS record query enabled", dig.Args)
	}
}

func TestGitleaksSettingsOverrideArgs(t *testing.T) {
	cmd, err := (&GitleaksModule{}).BuildCommand(&ScanContext{
		TargetType: "repository",
		RawInput:   "https://github.com/acme/repo",
		ModuleOptions: map[string]map[string]any{
			"secret.gitleaks": {
				"redact_percent": 55,
				"max_target_mb":  9,
			},
		},
	})
	if err != nil {
		t.Fatalf("gitleaks BuildCommand: %v", err)
	}
	if !slices.Contains(cmd.Args, "--redact=55") {
		t.Fatalf("gitleaks args missing redact flag: %v", cmd.Args)
	}
	assertFlagValue(t, cmd.Args, "--max-target-megabytes", "9")
}

func TestModuleSettingsAttachSecrets(t *testing.T) {
	wpscan, err := (&WpscanModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleSecrets: map[string]map[string]string{
			"web.wpscan": {"api_token": "wp-secret"},
		},
	})
	if err != nil {
		t.Fatalf("wpscan BuildCommand: %v", err)
	}
	assertFlagValue(t, wpscan.Args, "--api-token", "wp-secret")

	wayback, err := (&WaybackURLsModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleSecrets: map[string]map[string]string{
			"web.waybackurls": {"vt_api_key": "vt-secret"},
		},
	})
	if err != nil {
		t.Fatalf("wayback BuildCommand: %v", err)
	}
	if !slices.Contains(wayback.Env, "VT_API_KEY=vt-secret") {
		t.Fatalf("wayback env = %v, want VT_API_KEY", wayback.Env)
	}
}

func TestSubfinderProviderSecretsGenerateTempConfig(t *testing.T) {
	cmd, err := (&SubfinderModule{}).BuildCommand(&ScanContext{
		RootDomain: "example.com",
		ModuleSecrets: map[string]map[string]string{
			"recon.subfinder": {
				"provider_github":         "ghp_test",
				"provider_securitytrails": "st_one, st_two",
			},
		},
	})
	if err != nil {
		t.Fatalf("subfinder BuildCommand: %v", err)
	}
	if len(cmd.CleanupPaths) != 1 {
		t.Fatalf("CleanupPaths = %v, want one temp path", cmd.CleanupPaths)
	}
	defer os.RemoveAll(cmd.CleanupPaths[0])
	providerPath := flagValue(t, cmd.Args, "-pc")
	if strings.Contains(strings.Join(cmd.Args, " "), "ghp_test") {
		t.Fatalf("secret leaked into args: %v", cmd.Args)
	}
	body, err := os.ReadFile(providerPath)
	if err != nil {
		t.Fatalf("read provider config: %v", err)
	}
	text := string(body)
	for _, want := range []string{
		"github:",
		`  - "ghp_test"`,
		"securitytrails:",
		`  - "st_one"`,
		`  - "st_two"`,
	} {
		if !strings.Contains(text, want) {
			t.Fatalf("provider config missing %q:\n%s", want, text)
		}
	}
}

func TestSubfinderProviderSchemaIncludesAPIKeys(t *testing.T) {
	for _, schema := range ModuleSettingsSchemas() {
		if schema.ModuleID != "recon.subfinder" {
			continue
		}
		for _, want := range []string{"provider_github", "provider_securitytrails", "provider_virustotal", "provider_shodan"} {
			found := false
			for _, secret := range schema.Secrets {
				if secret.Key == want {
					found = true
					break
				}
			}
			if !found {
				t.Fatalf("subfinder schema missing secret %s", want)
			}
		}
		return
	}
	t.Fatal("missing subfinder settings schema")
}

func TestModuleSettingsSchemasIncludePassiveControls(t *testing.T) {
	schemas := map[string]ModuleSettingsSchema{}
	for _, schema := range ModuleSettingsSchemas() {
		schemas[schema.ModuleID] = schema
	}

	for _, moduleID := range []string{
		"recon.whois",
		"recon.dig",
		"recon.openssl",
		"recon.takeover",
		"secret.gitleaks",
		"web.httpx_validate",
		"web.kxss",
		"web.uro",
		"web.unfurl",
		"web.sensitive",
		"web.graphql",
		"web.openredirect",
		"web.ssti",
		"web.verbtamper",
		"web.jwtaudit",
	} {
		schema, ok := schemas[moduleID]
		if !ok {
			t.Fatalf("missing settings schema for %s", moduleID)
		}
		if len(schema.Options) == 0 {
			t.Fatalf("schema %s has no options", moduleID)
		}
	}
}

func TestVerbTamperSettingsFilterVerbs(t *testing.T) {
	got := configuredTestVerbs(false, false)
	if !slices.Equal(got, []string{"OPTIONS"}) {
		t.Fatalf("configuredTestVerbs(false,false) = %v, want OPTIONS only", got)
	}

	got = configuredTestVerbs(false, true)
	if !slices.Equal(got, []string{"OPTIONS", "TRACE"}) {
		t.Fatalf("configuredTestVerbs(false,true) = %v, want OPTIONS and TRACE", got)
	}
}

func TestJWTAuditSensitiveKeysSetting(t *testing.T) {
	token := "eyJhbGciOiJIUzI1NiJ9.eyJjdXN0b21fc2VjcmV0IjoidmFsdWUifQ.signature"
	findings := analyzeJWT(token, []string{"custom_secret"})
	if len(findings) == 0 {
		t.Fatal("expected finding for configured sensitive JWT key")
	}

	found := false
	for _, finding := range findings {
		if finding.Finding != nil && finding.Finding.Title == "Sensitive Data in JWT Payload" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected sensitive payload finding, got %#v", findings)
	}
}

func TestNativeModuleSettingsSchemasExposeOptionsAndGates(t *testing.T) {
	schemas := ModuleSettingsSchemas()
	byID := make(map[string]ModuleSettingsSchema, len(schemas))
	for _, schema := range schemas {
		byID[schema.ModuleID] = schema
	}

	authorized, ok := byID["bh.credstuffing"]
	if !ok {
		t.Fatal("bh.credstuffing settings schema not registered")
	}
	if len(authorized.Secrets) == 0 || authorized.Secrets[0].Key != "authorized" {
		t.Fatalf("bh.credstuffing gates = %#v", authorized.Secrets)
	}
	for _, option := range authorized.Options {
		if option.Key == "authorized" {
			t.Fatal("authorized gate must not be duplicated as a regular option")
		}
	}

	vulnscan, ok := byID["bh.vulnscan"]
	if !ok {
		t.Fatal("bh.vulnscan settings schema not registered")
	}
	found := false
	for _, option := range vulnscan.Options {
		if option.Key == "parallelism" {
			found = true
			if option.Type != "integer" || option.Default != 10 {
				t.Fatalf("parallelism schema = %#v", option)
			}
		}
	}
	if !found {
		t.Fatal("bh.vulnscan parallelism option not exposed")
	}
}

func assertFlagValue(t *testing.T, args []string, flag, want string) {
	t.Helper()
	got := flagValue(t, args, flag)
	if got != want {
		t.Fatalf("%s = %q, want %q; args=%v", flag, got, want, args)
	}
}

func flagValue(t *testing.T, args []string, flag string) string {
	t.Helper()
	for idx, arg := range args {
		if arg == flag && idx+1 < len(args) {
			return args[idx+1]
		}
	}
	t.Fatalf("flag %s not found in args: %v", flag, args)
	return ""
}
