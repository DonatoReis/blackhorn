package modules

import (
	"strings"
	"time"
)

// UroModule filtra e deduplica URLs usando uro (s0md3v/uro).
//
// O wrapper ~/.orbit/tools/uro usa `python3 -m uro.uro` que falha com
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

func (m *UroModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{
		Binary: "python3",
		Args: []string{
			"-c", "from uro.uro import main; main()",
			"-i", StdinFilePlaceholder,
		},
		Timeout: 2 * time.Minute,
	}, nil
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
