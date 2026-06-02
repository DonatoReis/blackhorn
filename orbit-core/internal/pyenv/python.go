package pyenv

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

const (
	MinMajor = 3
	MinMinor = 10
)

type PythonRuntime struct {
	Path     string
	Version  string
	Major    int
	Minor    int
	Patch    int
	Outdated bool
}

type ResolveError struct {
	Best *PythonRuntime
}

func (e *ResolveError) Error() string {
	if e != nil && e.Best != nil {
		return fmt.Sprintf("python runtime incompatible: %s is %s, need >= %d.%d", e.Best.Path, e.Best.Version, MinMajor, MinMinor)
	}
	return fmt.Sprintf("python runtime not found; need Python >= %d.%d", MinMajor, MinMinor)
}

func ResolveModernPython() (PythonRuntime, error) {
	return ResolveModernPythonFromEnv(os.Getenv("ORBIT_PYTHON"), os.Getenv("PATH"))
}

func ResolveModernPythonFromEnv(orbitPython, pathEnv string) (PythonRuntime, error) {
	return ResolveModernPythonCandidates(pythonCandidates(orbitPython, pathEnv))
}

func ResolveModernPythonCandidates(candidates []string) (PythonRuntime, error) {
	var best *PythonRuntime
	for _, candidate := range dedupe(candidates) {
		if strings.TrimSpace(candidate) == "" {
			continue
		}
		runtime, err := InspectPython(candidate)
		if err != nil {
			continue
		}
		if best == nil || compareRuntime(runtime, *best) > 0 {
			copy := runtime
			best = &copy
		}
		if !runtime.Outdated {
			return runtime, nil
		}
	}
	if best != nil {
		return PythonRuntime{}, &ResolveError{Best: best}
	}
	return PythonRuntime{}, &ResolveError{}
}

func InspectPython(path string) (PythonRuntime, error) {
	out, err := exec.Command(path, "-c", "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}')").CombinedOutput()
	if err != nil {
		return PythonRuntime{}, err
	}
	major, minor, patch, version, err := parseVersion(string(out))
	if err != nil {
		return PythonRuntime{}, err
	}
	return PythonRuntime{
		Path:     path,
		Version:  version,
		Major:    major,
		Minor:    minor,
		Patch:    patch,
		Outdated: major < MinMajor || major == MinMajor && minor < MinMinor,
	}, nil
}

func CommonPathDirs() []string {
	return CommonPathDirsFromEnv(os.Getenv("PATH"))
}

func CommonPathDirsFromEnv(pathEnv string) []string {
	dirs := make([]string, 0)
	if runtime, err := ResolveModernPythonFromEnv(os.Getenv("ORBIT_PYTHON"), pathEnv); err == nil {
		dirs = append(dirs, filepath.Dir(runtime.Path))
	}
	dirs = append(dirs, "/opt/homebrew/bin", "/usr/local/bin")
	if pathEnv != "" {
		dirs = append(dirs, filepath.SplitList(pathEnv)...)
	}
	dirs = append(dirs, "/usr/bin", "/bin", "/usr/sbin", "/sbin")
	return dedupe(dirs)
}

func pythonCandidates(orbitPython, pathEnv string) []string {
	candidates := make([]string, 0)
	if strings.TrimSpace(orbitPython) != "" {
		candidates = append(candidates, orbitPython)
	}
	candidates = append(candidates, "/opt/homebrew/bin/python3", "/usr/local/bin/python3")
	if pathEnv != "" {
		for _, dir := range filepath.SplitList(pathEnv) {
			candidates = append(candidates, filepath.Join(dir, "python3"))
		}
	}
	return candidates
}

func compareRuntime(a, b PythonRuntime) int {
	if a.Major != b.Major {
		return a.Major - b.Major
	}
	if a.Minor != b.Minor {
		return a.Minor - b.Minor
	}
	return a.Patch - b.Patch
}

var versionPattern = regexp.MustCompile(`(\d+)\.(\d+)(?:\.(\d+))?`)

func parseVersion(text string) (major, minor, patch int, version string, err error) {
	match := versionPattern.FindStringSubmatch(text)
	if len(match) == 0 {
		return 0, 0, 0, "", fmt.Errorf("parse python version: %q", strings.TrimSpace(text))
	}
	major, _ = strconv.Atoi(match[1])
	minor, _ = strconv.Atoi(match[2])
	if match[3] != "" {
		patch, _ = strconv.Atoi(match[3])
	}
	version = fmt.Sprintf("%d.%d.%d", major, minor, patch)
	return major, minor, patch, version, nil
}

func dedupe(values []string) []string {
	seen := make(map[string]bool, len(values))
	result := make([]string, 0, len(values))
	for _, value := range values {
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		result = append(result, value)
	}
	return result
}
