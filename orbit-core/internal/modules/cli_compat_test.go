package modules

import "testing"

func TestArjunUsesImportFileInsteadOfStdinFlag(t *testing.T) {
	cmd, err := (&ArjunModule{}).BuildCommand(&ScanContext{
		ScanID:       "scan-1",
		DataDir:      "/tmp/orbit",
		RootDomain:   "example.com",
		WebEndpoints: []string{"https://a.example.com", "https://b.example.com"},
	})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if containsArg(cmd.Args, "--stdin") {
		t.Fatalf("arjun args still contain unsupported --stdin: %#v", cmd.Args)
	}
	if !containsArg(cmd.Args, "-i") || !containsArg(cmd.Args, StdinFilePlaceholder) {
		t.Fatalf("arjun args = %#v, want import file placeholder", cmd.Args)
	}
	if !containsArg(cmd.Args, "-o") || !containsArg(cmd.Args, "/dev/stdout") {
		t.Fatalf("arjun args = %#v, want JSON output to stdout", cmd.Args)
	}
}

func TestKatanaUsesListFileAndJsonlFlag(t *testing.T) {
	cmd, err := (&KatanaModule{}).BuildCommand(&ScanContext{RootDomain: "example.com", DataDir: "/tmp/orbit"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if containsArg(cmd.Args, "-json") {
		t.Fatalf("katana args still contain unsupported -json: %#v", cmd.Args)
	}
	if !containsArg(cmd.Args, "-list") || !containsArg(cmd.Args, StdinFilePlaceholder) || !containsArg(cmd.Args, "-j") {
		t.Fatalf("katana args = %#v, want -list placeholder and -j", cmd.Args)
	}
}

func TestNucleiUsesCurrentProjectDiscoveryFlags(t *testing.T) {
	cmd, err := (&NucleiModule{}).BuildCommand(&ScanContext{RootDomain: "example.com", DataDir: "/tmp/orbit"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	for _, unsupported := range []string{"-json", "-no-mhe", "-no-update-check", "-rate-limit"} {
		if containsArg(cmd.Args, unsupported) {
			t.Fatalf("nuclei args contain unsupported %s: %#v", unsupported, cmd.Args)
		}
	}
	// nuclei v3+: -duc e -nmhe foram removidos; -up substitui -duc; -fr e -timeout adicionados
	for _, required := range []string{"-list", StdinFilePlaceholder, "-j", "-s", "-rl", "-up", "-fr", "-timeout"} {
		if !containsArg(cmd.Args, required) {
			t.Fatalf("nuclei args = %#v, missing %s", cmd.Args, required)
		}
	}
	for _, removed := range []string{"-nmhe", "-duc"} {
		if containsArg(cmd.Args, removed) {
			t.Fatalf("nuclei args contain removed flag %s (nuclei v3 incompatible): %#v", removed, cmd.Args)
		}
	}
}

func TestTestsslDoesNotUseUnsupportedNoHeader(t *testing.T) {
	cmd, err := (&TestsslModule{}).BuildCommand(&ScanContext{RootDomain: "example.com"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if containsArg(cmd.Args, "--no-header") {
		t.Fatalf("testssl args contain unsupported --no-header: %#v", cmd.Args)
	}
}

func TestOpensslForcesStdinEOF(t *testing.T) {
	cmd, err := (&OpensslModule{}).BuildCommand(&ScanContext{RootDomain: "example.com"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if !cmd.ForceStdinEOF {
		t.Fatal("openssl should force stdin EOF")
	}
	if len(cmd.AllowExitCodes) != 0 {
		t.Fatalf("AllowExitCodes = %#v, want no generic exit-code masking", cmd.AllowExitCodes)
	}
}

func TestWpscanNormalizesURLAndAllowsNotWordPressExit(t *testing.T) {
	cmd, err := (&WpscanModule{}).BuildCommand(&ScanContext{RootDomain: "example.com", DataDir: "/tmp/orbit"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if !containsArg(cmd.Args, "https://example.com") {
		t.Fatalf("wpscan args = %#v, want https URL", cmd.Args)
	}
	if len(cmd.AllowExitCodes) != 1 || cmd.AllowExitCodes[0] != 4 {
		t.Fatalf("AllowExitCodes = %#v, want [4]", cmd.AllowExitCodes)
	}
}

func containsArg(args []string, want string) bool {
	for _, arg := range args {
		if arg == want {
			return true
		}
	}
	return false
}
