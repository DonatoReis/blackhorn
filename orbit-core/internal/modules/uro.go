package modules

import (
	"strings"
	"time"
)

// UroModule filtra e deduplica URLs usando uro (s0md3v/uro).
//
// O wrapper ~/.blackhorn/tools/uro usa `python3 -m uro.uro` que falha com
// ModuleNotFoundError no ambiente do Tauri.  O entry point real é
// `uro.uro:main`; invocamos via `python3 -c "from uro.uro import main; main()"`.
//
// uro não aceita stdin de forma confiável nesse wrapper — usa -i <arquivo>.
// O runner escreve o arquivo de stdin quando o arg contém StdinFilePlaceholder.
type UroModule struct{}

func (m *UroModule) ID() string           { return "web.uro" }
func (m *UroModule) Name() string         { return "uro" }
func (m *UroModule) BinaryName() string   { return "python3" }
func (m *UroModule) Intensity() Intensity { return IntensityPassive }

func (m *UroModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *UroModule) Produces() []ContextKey      { return []ContextKey{KeyWebEndpoints} }

func (m *UroModule) BuildCommand(ctx *ScanContext) (*Command, error) {
	moduleID := m.ID()
	args := []string{
		"-c", "from uro.uro import main; main()",
		"-i", StdinFilePlaceholder,
	}
	args = appendDelimitedArgs(args, "-w", optionString(ctx, moduleID, "whitelist_extensions", ""))
	args = appendDelimitedArgs(args, "-b", optionString(ctx, moduleID, "blacklist_extensions", ""))
	args = appendDelimitedArgs(args, "-f", optionString(ctx, moduleID, "filters", ""))

	return &Command{
		Binary:  "python3",
		Args:    args,
		Timeout: time.Duration(optionInt(ctx, moduleID, "timeout", 120, 10, 600)) * time.Second,
	}, nil
}

func appendDelimitedArgs(args []string, flag, raw string) []string {
	values := splitDelimitedValues(raw)
	if len(values) == 0 {
		return args
	}
	args = append(args, flag)
	return append(args, values...)
}

func splitDelimitedValues(raw string) []string {
	fields := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == '\n' || r == '\r' || r == '\t' || r == ' '
	})
	values := make([]string, 0, len(fields))
	for _, field := range fields {
		value := strings.TrimSpace(field)
		if value != "" {
			values = append(values, value)
		}
	}
	return values
}

func (m *UroModule) ParseLine(line string) (*Output, error) {
	line = strings.TrimSpace(line)
	if line == "" {
		return nil, nil
	}
	if !strings.HasPrefix(line, "http://") && !strings.HasPrefix(line, "https://") {
		return nil, nil
	}
	return &Output{
		Type:       OutputURL,
		AssetType:  "url",
		Value:      line,
		Properties: map[string]any{"source": "uro"},
	}, nil
}

func (m *UroModule) OnComplete(_ *ScanContext, _ []Output) []Output { return nil }

func (m *UroModule) RetainOutputHistory() bool { return false }
