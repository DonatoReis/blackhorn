package reports

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

// SARIF 2.1.0 — Static Analysis Results Interchange Format
// https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html

type sarifLog struct {
	Version string     `json:"version"`
	Schema  string     `json:"$schema"`
	Runs    []sarifRun `json:"runs"`
}

type sarifRun struct {
	Tool    sarifTool     `json:"tool"`
	Results []sarifResult `json:"results"`
}

type sarifTool struct {
	Driver sarifDriver `json:"driver"`
}

type sarifDriver struct {
	Name           string      `json:"name"`
	Version        string      `json:"version"`
	InformationURI string      `json:"informationUri"`
	Rules          []sarifRule `json:"rules"`
}

type sarifRule struct {
	ID               string                 `json:"id"`
	Name             string                 `json:"name"`
	ShortDescription sarifMessage           `json:"shortDescription"`
	FullDescription  sarifMessage           `json:"fullDescription"`
	Properties       map[string]interface{} `json:"properties,omitempty"`
}

type sarifResult struct {
	RuleID     string                 `json:"ruleId"`
	Level      string                 `json:"level"`
	Message    sarifMessage           `json:"message"`
	Locations  []sarifLocation        `json:"locations,omitempty"`
	Properties map[string]interface{} `json:"properties,omitempty"`
}

type sarifLocation struct {
	PhysicalLocation sarifPhysicalLocation `json:"physicalLocation"`
}

type sarifPhysicalLocation struct {
	ArtifactLocation sarifArtifactLocation `json:"artifactLocation"`
}

type sarifArtifactLocation struct {
	URI string `json:"uri"`
}

type sarifMessage struct {
	Text string `json:"text"`
}

func severityToSARIFLevel(severity string) string {
	switch strings.ToLower(severity) {
	case "critical", "high":
		return "error"
	case "medium":
		return "warning"
	default:
		return "note"
	}
}

func writeSARIF(path string, data *reportData) error {
	// Deduplica regras por module_id
	ruleMap := map[string]sarifRule{}
	for _, f := range data.Findings {
		if _, ok := ruleMap[f.ModuleID]; !ok {
			ruleMap[f.ModuleID] = sarifRule{
				ID:               f.ModuleID,
				Name:             f.ModuleID,
				ShortDescription: sarifMessage{Text: fmt.Sprintf("Module: %s", f.ModuleID)},
				FullDescription:  sarifMessage{Text: fmt.Sprintf("Findings from BLACKHORN module %s", f.ModuleID)},
			}
		}
	}
	rules := make([]sarifRule, 0, len(ruleMap))
	for _, r := range ruleMap {
		rules = append(rules, r)
	}

	results := make([]sarifResult, 0, len(data.Findings))
	for _, f := range data.Findings {
		res := sarifResult{
			RuleID:  f.ModuleID,
			Level:   severityToSARIFLevel(f.Severity),
			Message: sarifMessage{Text: fmt.Sprintf("[%s] %s — %s", strings.ToUpper(f.Severity), f.Title, f.Description)},
			Properties: map[string]interface{}{
				"severity":   f.Severity,
				"risk_score": f.RiskScore,
				"status":     f.Status,
				"confidence": f.Confidence,
			},
		}
		if f.AssetValue != "" {
			res.Locations = []sarifLocation{{
				PhysicalLocation: sarifPhysicalLocation{
					ArtifactLocation: sarifArtifactLocation{URI: f.AssetValue},
				},
			}}
		}
		results = append(results, res)
	}

	log := sarifLog{
		Version: "2.1.0",
		Schema:  "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
		Runs: []sarifRun{{
			Tool: sarifTool{
				Driver: sarifDriver{
					Name:           "BLACKHORN Security",
					Version:        "1.0.0",
					InformationURI: "https://blackhorn.app",
					Rules:          rules,
				},
			},
			Results: results,
		}},
	}

	b, err := json.MarshalIndent(log, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0600)
}
