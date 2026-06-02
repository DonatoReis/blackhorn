package modules

import "testing"

func TestParamSpiderBuildCommandStreamsURLs(t *testing.T) {
	m := &ParamSpiderModule{}
	cmd, err := m.BuildCommand(&ScanContext{RootDomain: "example.com"})
	if err != nil {
		t.Fatalf("BuildCommand error: %v", err)
	}
	if cmd.Binary != "paramspider" {
		t.Fatalf("binary = %q, want paramspider", cmd.Binary)
	}
	// Verifica apenas os args essenciais (ordem pode variar, --exclude-sources foi adicionado)
	wantSubset := []string{"-d", "example.com", "-s", "--exclude-sources", "waybackmachine"}
	for _, w := range wantSubset {
		if !containsArg(cmd.Args, w) {
			t.Fatalf("args = %#v, missing expected arg %q", cmd.Args, w)
		}
	}
}

func TestParamSpiderParseLineStripsAnsiAndIgnoresProgress(t *testing.T) {
	m := &ParamSpiderModule{}
	out, err := m.ParseLine("\x1b[36mhttp://www.example.com/page.php?id=FUZZ\x1b[0m")
	if err != nil {
		t.Fatalf("ParseLine error: %v", err)
	}
	if out == nil {
		t.Fatal("expected URL output")
	}
	if out.Value != "http://www.example.com/page.php?id=FUZZ" {
		t.Fatalf("value = %q", out.Value)
	}

	out, err = m.ParseLine("\x1b[33m[INFO]\x1b[0m Found 10 URLs")
	if err != nil {
		t.Fatalf("ParseLine progress error: %v", err)
	}
	if out != nil {
		t.Fatalf("progress line returned output: %#v", out)
	}
}
