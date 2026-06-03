package db

import "time"

type Project struct {
	ID           string     `json:"id"`
	Name         string     `json:"name"`
	Client       *string    `json:"client,omitempty"`
	Description  *string    `json:"description,omitempty"`
	Color        *string    `json:"color,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
	TargetsCount int        `json:"targets_count"`
	LastScanAt   *time.Time `json:"last_scan_at,omitempty"`
}

type Target struct {
	ID                string    `json:"id"`
	ProjectID         string    `json:"project_id"`
	RawInput          string    `json:"raw_input"`
	Type              string    `json:"type"`
	NormalizedValue   string    `json:"normalized_value"`
	ScopePolicy       string    `json:"scope_policy"`
	AuthorizationNote *string   `json:"authorization_note,omitempty"`
	CreatedAt         time.Time `json:"created_at"`
}

type Scan struct {
	ID            string     `json:"id"`
	TargetID      string     `json:"target_id"`
	TargetValue   string     `json:"target_value,omitempty"`
	Status        string     `json:"status"`
	Profile       string     `json:"profile"`
	Plan          string     `json:"plan"`
	StartedAt     *time.Time `json:"started_at,omitempty"`
	CompletedAt   *time.Time `json:"completed_at,omitempty"`
	DurationSecs  *int       `json:"duration_secs,omitempty"`
	AssetsFound   int        `json:"assets_found"`
	FindingsCount int        `json:"findings_count"`
	CriticalCount int        `json:"critical_count"`
	HighCount     int        `json:"high_count"`
	MediumCount   int        `json:"medium_count"`
	LowCount      int        `json:"low_count"`
	Summary       *string    `json:"summary,omitempty"`
	ErrorMessage  *string    `json:"error_message,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

type ScanJob struct {
	ID              string     `json:"id"`
	ScanID          string     `json:"scan_id"`
	ModuleID        string     `json:"module_id"`
	ModuleName      string     `json:"module_name"`
	Status          string     `json:"status"`
	StartedAt       *time.Time `json:"started_at,omitempty"`
	CompletedAt     *time.Time `json:"completed_at,omitempty"`
	DurationMs      *int       `json:"duration_ms,omitempty"`
	OutputsCount    int        `json:"outputs_count"`
	ExitCode        *int       `json:"exit_code,omitempty"`
	ErrorMessage    *string    `json:"error_message,omitempty"`
	TimedOut        bool       `json:"timed_out"`
	SkipReason      string     `json:"skip_reason,omitempty"`
	StderrPreview   string     `json:"stderr_preview,omitempty"`
	StdoutPreview   string     `json:"stdout_preview,omitempty"`
	ResolvedBinary  string     `json:"resolved_binary,omitempty"`
	StdinLinesCount int        `json:"stdin_lines_count,omitempty"`
	CommandPreview  string     `json:"command_preview,omitempty"`
	ProcessID       int        `json:"process_id,omitempty"`
}

type Asset struct {
	ID          string    `json:"id"`
	ScanID      string    `json:"scan_id"`
	Type        string    `json:"type"`
	Value       string    `json:"value"`
	Fingerprint string    `json:"fingerprint"`
	Properties  string    `json:"properties"`
	Criticality float64   `json:"criticality"`
	InScope     bool      `json:"in_scope"`
	FirstSeen   time.Time `json:"first_seen"`
	LastSeen    time.Time `json:"last_seen"`
}

type AssetRelation struct {
	ID        string    `json:"id"`
	ScanID    string    `json:"scan_id"`
	FromID    string    `json:"from_id"`
	ToID      string    `json:"to_id"`
	Relation  string    `json:"relation"`
	CreatedAt time.Time `json:"created_at"`
}

type Finding struct {
	ID            string    `json:"id"`
	ScanID        string    `json:"scan_id"`
	ScanJobID     *string   `json:"scan_job_id,omitempty"`
	AssetID       *string   `json:"asset_id,omitempty"`
	AssetValue    string    `json:"asset_value,omitempty"`
	AssetType     string    `json:"asset_type,omitempty"`
	Type          string    `json:"type"`
	Title         string    `json:"title"`
	Description   string    `json:"description"`
	Severity      string    `json:"severity"`
	RiskScore     float64   `json:"risk_score"`
	Confidence    string    `json:"confidence"`
	CvssVector    *string   `json:"cvss_vector,omitempty"`
	CveIDs        string    `json:"cve_ids"`
	CweIDs        string    `json:"cwe_ids"`
	TemplateID    *string   `json:"template_id,omitempty"`
	Status        string    `json:"status"`
	StatusReason  string    `json:"status_reason,omitempty"`
	Notes         string    `json:"notes,omitempty"`
	CustomTags    string    `json:"custom_tags,omitempty"`
	Remediation   *string   `json:"remediation,omitempty"`
	References    string    `json:"references"`
	Tags          string    `json:"tags"`
	Metadata      string    `json:"metadata,omitempty"`
	ModuleID      string    `json:"module_id"`
	FoundAt       time.Time `json:"found_at"`
	UpdatedAt     time.Time `json:"updated_at"`
	EvidenceCount int       `json:"evidence_count"`
}

type Evidence struct {
	ID          string    `json:"id"`
	FindingID   string    `json:"finding_id"`
	Type        string    `json:"type"`
	FilePath    string    `json:"file_path"`
	HashSHA256  string    `json:"hash_sha256"`
	SizeBytes   int64     `json:"size_bytes"`
	Preview     string    `json:"preview"`
	Entropy     float64   `json:"entropy"`
	CollectedAt time.Time `json:"collected_at"`
}

type ToolVersion struct {
	ID           string    `json:"id"`
	Version      string    `json:"version"`
	ResolvedAt   time.Time `json:"resolved_at"`
	ResolvedPath string    `json:"resolved_path"`
}

type ReportHistory struct {
	ID         string    `json:"id"`
	ScanID     string    `json:"scan_id"`
	Format     string    `json:"format"`
	ReportType string    `json:"report_type"`
	FilePath   string    `json:"file_path"`
	SizeBytes  int64     `json:"size_bytes"`
	CreatedAt  time.Time `json:"created_at"`
}
