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
	want := []string{"-d", "example.com", "-s"}
	if len(cmd.Args) != len(want) {
		t.Fatalf("args = %#v, want %#v", cmd.Args, want)
	}
	for i := range want {
		if cmd.Args[i] != want[i] {
			t.Fatalf("args = %#v, want %#v", cmd.Args, want)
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
