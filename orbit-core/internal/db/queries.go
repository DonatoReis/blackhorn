package db

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/orbit-security/orbit-core/internal/privacy"
)

// ─── Projects ────────────────────────────────────────────────────

func (db *DB) ListProjects(ctx context.Context) ([]Project, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT p.id, p.name, p.client, p.description, p.color, p.created_at, p.updated_at,
		       COUNT(DISTINCT t.id) as targets_count
		FROM projects p
		LEFT JOIN targets t ON t.project_id = p.id
		GROUP BY p.id
		ORDER BY p.updated_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	projects := make([]Project, 0, 16)
	for rows.Next() {
		var p Project
		var createdAt, updatedAt string
		err := rows.Scan(&p.ID, &p.Name, &p.Client, &p.Description, &p.Color,
			&createdAt, &updatedAt, &p.TargetsCount)
		if err != nil {
			return nil, err
		}
		p.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		p.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		projects = append(projects, p)
	}
	if projects == nil {
		projects = []Project{}
	}
	return projects, rows.Err()
}

func (db *DB) CreateProject(ctx context.Context, name string, client, description *string) (*Project, error) {
	now := time.Now().UTC()
	p := &Project{
		ID:          uuid.NewString(),
		Name:        name,
		Client:      client,
		Description: description,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO projects (id, name, client, description, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		p.ID, p.Name, p.Client, p.Description,
		p.CreatedAt.Format(time.RFC3339), p.UpdatedAt.Format(time.RFC3339),
	)
	return p, err
}

func (db *DB) DeleteProject(ctx context.Context, id string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM projects WHERE id = ?`, id)
	return err
}

// ─── Scans ───────────────────────────────────────────────────────

func (db *DB) CreateScan(ctx context.Context, targetID, profile, planJSON string) (*Scan, error) {
	now := time.Now().UTC()
	s := &Scan{
		ID:        uuid.NewString(),
		TargetID:  targetID,
		Status:    "planning",
		Profile:   profile,
		Plan:      planJSON,
		CreatedAt: now,
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO scans (id, target_id, status, profile, plan, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		s.ID, s.TargetID, s.Status, s.Profile, s.Plan, s.CreatedAt.Format(time.RFC3339),
	)
	return s, err
}

func (db *DB) GetScan(ctx context.Context, scanID string) (*Scan, error) {
	row := db.QueryRowContext(ctx, `
		SELECT s.id, s.target_id, t.normalized_value, s.status, s.profile, s.plan,
		       s.started_at, s.completed_at, s.duration_secs,
		       COALESCE(s.assets_found, 0), COALESCE(s.findings_count, 0),
		       COALESCE(s.critical_count, 0), COALESCE(s.high_count, 0),
		       COALESCE(s.medium_count, 0), COALESCE(s.low_count, 0),
		       s.summary, s.error_message, s.created_at
		FROM scans s
		JOIN targets t ON t.id = s.target_id
		WHERE s.id = ?
	`, scanID)

	var s Scan
	var createdAt string
	var startedAt, completedAt, summary, errorMsg *string
	err := row.Scan(
		&s.ID, &s.TargetID, &s.TargetValue, &s.Status, &s.Profile, &s.Plan,
		&startedAt, &completedAt, &s.DurationSecs,
		&s.AssetsFound, &s.FindingsCount, &s.CriticalCount, &s.HighCount,
		&s.MediumCount, &s.LowCount, &summary, &errorMsg, &createdAt,
	)
	if err != nil {
		return nil, err
	}
	s.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
	if startedAt != nil {
		t, _ := time.Parse(time.RFC3339, *startedAt)
		s.StartedAt = &t
	}
	if completedAt != nil {
		t, _ := time.Parse(time.RFC3339, *completedAt)
		s.CompletedAt = &t
	}
	s.Summary = summary
	s.ErrorMessage = errorMsg
	return &s, nil
}

func (db *DB) UpdateScanStatus(ctx context.Context, scanID, status string) error {
	_, err := db.ExecContext(ctx,
		`UPDATE scans SET status = ? WHERE id = ?`, status, scanID)
	return err
}

func (db *DB) CompleteScan(ctx context.Context, scanID, status string, durationSecs int) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE scans SET status = ?, completed_at = ?, duration_secs = ? WHERE id = ?`,
		status, now, durationSecs, scanID)
	return err
}

func (db *DB) UpdateScanCounts(ctx context.Context, scanID string) error {
	_, err := db.ExecContext(ctx, `
		UPDATE scans
		SET
			assets_found   = COALESCE((SELECT COUNT(*) FROM assets   WHERE scan_id = ?), 0),
			findings_count = COALESCE((SELECT COUNT(*) FROM findings WHERE scan_id = ?), 0),
			critical_count = COALESCE((SELECT SUM(severity = 'critical') FROM findings WHERE scan_id = ?), 0),
			high_count     = COALESCE((SELECT SUM(severity = 'high')     FROM findings WHERE scan_id = ?), 0),
			medium_count   = COALESCE((SELECT SUM(severity = 'medium')   FROM findings WHERE scan_id = ?), 0),
			low_count      = COALESCE((SELECT SUM(severity = 'low')      FROM findings WHERE scan_id = ?), 0)
		WHERE id = ?
	`, scanID, scanID, scanID, scanID, scanID, scanID, scanID)
	return err
}

func (db *DB) ListScans(ctx context.Context, projectID *string) ([]Scan, error) {
	return db.ListScansPage(ctx, projectID, 100, 0)
}

func (db *DB) ListScansPage(ctx context.Context, projectID *string, limit, offset int) ([]Scan, error) {
	if limit <= 0 {
		limit = 100
	}
	if limit > 500 {
		limit = 500
	}
	if offset < 0 {
		offset = 0
	}

	query := `
		SELECT s.id, s.target_id, t.normalized_value, s.status, s.profile, s.plan,
		       s.started_at, s.completed_at, s.duration_secs,
		       COALESCE(s.assets_found, 0), COALESCE(s.findings_count, 0),
		       COALESCE(s.critical_count, 0), COALESCE(s.high_count, 0),
		       COALESCE(s.medium_count, 0), COALESCE(s.low_count, 0),
		       s.summary, s.error_message, s.created_at
		FROM scans s
		JOIN targets t ON t.id = s.target_id
	`
	args := []any{}
	if projectID != nil {
		query += ` WHERE t.project_id = ?`
		args = append(args, *projectID)
	}
	query += ` ORDER BY s.created_at DESC LIMIT ? OFFSET ?`
	args = append(args, limit, offset)

	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	scans := make([]Scan, 0, 32)
	for rows.Next() {
		var s Scan
		var createdAt string
		var startedAt, completedAt, summary, errorMsg *string
		err := rows.Scan(
			&s.ID, &s.TargetID, &s.TargetValue, &s.Status, &s.Profile, &s.Plan,
			&startedAt, &completedAt, &s.DurationSecs,
			&s.AssetsFound, &s.FindingsCount, &s.CriticalCount, &s.HighCount,
			&s.MediumCount, &s.LowCount, &summary, &errorMsg, &createdAt,
		)
		if err != nil {
			return nil, err
		}
		s.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		s.Summary = summary
		s.ErrorMessage = errorMsg
		scans = append(scans, s)
	}
	if len(scans) == 0 {
		scans = []Scan{}
	}
	return scans, rows.Err()
}

// ─── Targets ─────────────────────────────────────────────────────

func (db *DB) CreateTarget(ctx context.Context, projectID, rawInput, targetType, normalizedValue string, authNote *string) (*Target, error) {
	now := time.Now().UTC()
	t := &Target{
		ID:                uuid.NewString(),
		ProjectID:         projectID,
		RawInput:          rawInput,
		Type:              targetType,
		NormalizedValue:   normalizedValue,
		ScopePolicy:       "{}",
		AuthorizationNote: authNote,
		CreatedAt:         now,
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO targets (id, project_id, raw_input, type, normalized_value, scope_policy, authorization_note, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		t.ID, t.ProjectID, t.RawInput, t.Type, t.NormalizedValue, t.ScopePolicy,
		t.AuthorizationNote, t.CreatedAt.Format(time.RFC3339),
	)
	return t, err
}

func (db *DB) GetTargetByID(ctx context.Context, targetID string) (*Target, error) {
	row := db.QueryRowContext(ctx,
		`SELECT id, project_id, raw_input, type, normalized_value, scope_policy, authorization_note, created_at
		 FROM targets WHERE id = ?`, targetID)
	var t Target
	var createdAt string
	err := row.Scan(&t.ID, &t.ProjectID, &t.RawInput, &t.Type, &t.NormalizedValue,
		&t.ScopePolicy, &t.AuthorizationNote, &createdAt)
	if err != nil {
		return nil, fmt.Errorf("get target: %w", err)
	}
	t.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
	return &t, nil
}

// ─── Assets ──────────────────────────────────────────────────────

func (db *DB) UpsertAsset(ctx context.Context, scanID, assetType, value, fingerprint string, properties map[string]any, inScope bool) (*Asset, error) {
	propsJSON, _ := json.Marshal(properties)
	now := time.Now().UTC().Format(time.RFC3339)

	var a Asset
	var firstSeen, lastSeen string
	var inScopeInt int
	err := db.QueryRowContext(ctx, `
		INSERT INTO assets (id, scan_id, type, value, fingerprint, properties, in_scope, first_seen, last_seen)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(scan_id, fingerprint) DO UPDATE SET last_seen = excluded.last_seen
		RETURNING id, scan_id, type, value, fingerprint, properties, criticality, in_scope, first_seen, last_seen
	`, uuid.NewString(), scanID, assetType, value, fingerprint, string(propsJSON), inScope, now, now).Scan(
		&a.ID, &a.ScanID, &a.Type, &a.Value, &a.Fingerprint, &a.Properties,
		&a.Criticality, &inScopeInt, &firstSeen, &lastSeen,
	)
	if err != nil {
		return nil, err
	}
	a.InScope = inScopeInt == 1
	a.FirstSeen, _ = time.Parse(time.RFC3339, firstSeen)
	a.LastSeen, _ = time.Parse(time.RFC3339, lastSeen)
	return &a, nil
}

func (db *DB) GetAssets(ctx context.Context, scanID string) ([]Asset, error) {
	return db.GetAssetsPage(ctx, scanID, 0, 0)
}

func (db *DB) GetAssetsPage(ctx context.Context, scanID string, limit, offset int) ([]Asset, error) {
	query := `SELECT id, scan_id, type, value, fingerprint, properties, criticality, in_scope, first_seen, last_seen
		 FROM assets WHERE scan_id = ? ORDER BY type, value`
	args := []any{scanID}
	if limit > 0 {
		if offset < 0 {
			offset = 0
		}
		query += ` LIMIT ? OFFSET ?`
		args = append(args, limit, offset)
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	assets := make([]Asset, 0, 128)
	for rows.Next() {
		var a Asset
		var firstSeen, lastSeen string
		var inScopeInt int
		err := rows.Scan(&a.ID, &a.ScanID, &a.Type, &a.Value, &a.Fingerprint,
			&a.Properties, &a.Criticality, &inScopeInt, &firstSeen, &lastSeen)
		if err != nil {
			return nil, err
		}
		a.InScope = inScopeInt == 1
		a.FirstSeen, _ = time.Parse(time.RFC3339, firstSeen)
		a.LastSeen, _ = time.Parse(time.RFC3339, lastSeen)
		assets = append(assets, a)
	}
	if len(assets) == 0 {
		assets = []Asset{}
	}
	return assets, rows.Err()
}

func (db *DB) GetAssetRelations(ctx context.Context, scanID string) ([]AssetRelation, error) {
	return db.GetAssetRelationsPage(ctx, scanID, 0, 0)
}

func (db *DB) GetAssetRelationsPage(ctx context.Context, scanID string, limit, offset int) ([]AssetRelation, error) {
	query := `SELECT id, scan_id, from_id, to_id, relation, created_at
		 FROM asset_relations WHERE scan_id = ? ORDER BY created_at DESC, id`
	args := []any{scanID}
	if limit > 0 {
		if offset < 0 {
			offset = 0
		}
		query += ` LIMIT ? OFFSET ?`
		args = append(args, limit, offset)
	}

	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	rels := make([]AssetRelation, 0, 64)
	for rows.Next() {
		var r AssetRelation
		var createdAt string
		if err := rows.Scan(&r.ID, &r.ScanID, &r.FromID, &r.ToID, &r.Relation, &createdAt); err != nil {
			return nil, err
		}
		r.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		rels = append(rels, r)
	}
	if rels == nil {
		rels = []AssetRelation{}
	}
	return rels, rows.Err()
}

// ─── Findings ────────────────────────────────────────────────────

func (db *DB) InsertFinding(ctx context.Context, f *Finding) error {
	now := time.Now().UTC().Format(time.RFC3339)
	metadata := strings.TrimSpace(f.Metadata)
	if metadata == "" {
		metadata = "{}"
	}
	_, err := db.ExecContext(ctx, `
		INSERT INTO findings
		(id, scan_id, scan_job_id, asset_id, type, title, description, severity, risk_score,
		 confidence, cvss_vector, cve_ids, cwe_ids, template_id, status, remediation,
		 "references", tags, module_id, found_at, updated_at, metadata)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		f.ID, f.ScanID, f.ScanJobID, f.AssetID, f.Type, f.Title, f.Description,
		f.Severity, f.RiskScore, f.Confidence, f.CvssVector, f.CveIDs, f.CweIDs,
		f.TemplateID, f.Status, f.Remediation, f.References, f.Tags, f.ModuleID,
		now, now, metadata,
	)
	return err
}

func (db *DB) GetFindings(ctx context.Context, scanID string) ([]Finding, error) {
	return db.GetFindingsPage(ctx, scanID, 0, 0)
}

func (db *DB) GetFindingsPage(ctx context.Context, scanID string, limit, offset int) ([]Finding, error) {
	query := `
		SELECT f.id, f.scan_id, f.scan_job_id, f.asset_id,
		       COALESCE(a.value, ''), COALESCE(a.type, ''),
		       f.type, f.title, f.description, f.severity, f.risk_score,
		       f.confidence, f.cvss_vector, f.cve_ids, f.cwe_ids, f.template_id,
		       f.status, f.remediation, f."references", f.tags, COALESCE(f.metadata, '{}'), f.module_id,
		       f.found_at, f.updated_at, COUNT(e.id) as evidence_count,
		       COALESCE(f.notes,''), COALESCE(f.custom_tags,'[]'), COALESCE(f.status_reason,'')
		FROM findings f
		LEFT JOIN assets a ON a.id = f.asset_id
		LEFT JOIN evidences e ON e.finding_id = f.id
		WHERE f.scan_id = ?
		GROUP BY f.id
		ORDER BY f.risk_score DESC, f.severity ASC
	`
	args := []any{scanID}
	if limit > 0 {
		if offset < 0 {
			offset = 0
		}
		query += ` LIMIT ? OFFSET ?`
		args = append(args, limit, offset)
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	findings := make([]Finding, 0, 64)
	for rows.Next() {
		var f Finding
		var foundAt, updatedAt string
		err := rows.Scan(
			&f.ID, &f.ScanID, &f.ScanJobID, &f.AssetID,
			&f.AssetValue, &f.AssetType,
			&f.Type, &f.Title, &f.Description, &f.Severity, &f.RiskScore,
			&f.Confidence, &f.CvssVector, &f.CveIDs, &f.CweIDs, &f.TemplateID,
			&f.Status, &f.Remediation, &f.References, &f.Tags, &f.Metadata, &f.ModuleID,
			&foundAt, &updatedAt, &f.EvidenceCount,
			&f.Notes, &f.CustomTags, &f.StatusReason,
		)
		if err != nil {
			return nil, err
		}
		f.FoundAt, _ = time.Parse(time.RFC3339, foundAt)
		f.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		findings = append(findings, f)
	}
	if findings == nil {
		findings = []Finding{}
	}
	return findings, rows.Err()
}

// GetFindingByID retorna um finding pelo ID com todos os campos.
func (db *DB) GetFindingByID(ctx context.Context, findingID string) (*Finding, error) {
	row := db.QueryRowContext(ctx, `
		SELECT f.id, f.scan_id, f.scan_job_id, f.asset_id,
		       COALESCE(a.value, ''), COALESCE(a.type, ''),
		       f.type, f.title, f.description, f.severity, f.risk_score,
		       f.confidence, f.cvss_vector, f.cve_ids, f.cwe_ids, f.template_id,
		       f.status, f.remediation, f."references", f.tags, COALESCE(f.metadata, '{}'), f.module_id,
		       f.found_at, f.updated_at, COUNT(e.id) as evidence_count,
		       COALESCE(f.notes,''), COALESCE(f.custom_tags,'[]'), COALESCE(f.status_reason,'')
		FROM findings f
		LEFT JOIN assets a ON a.id = f.asset_id
		LEFT JOIN evidences e ON e.finding_id = f.id
		WHERE f.id = ?
		GROUP BY f.id
	`, findingID)
	var f Finding
	var foundAt, updatedAt string
	err := row.Scan(
		&f.ID, &f.ScanID, &f.ScanJobID, &f.AssetID,
		&f.AssetValue, &f.AssetType,
		&f.Type, &f.Title, &f.Description, &f.Severity, &f.RiskScore,
		&f.Confidence, &f.CvssVector, &f.CveIDs, &f.CweIDs, &f.TemplateID,
		&f.Status, &f.Remediation, &f.References, &f.Tags, &f.Metadata, &f.ModuleID,
		&foundAt, &updatedAt, &f.EvidenceCount,
		&f.Notes, &f.CustomTags, &f.StatusReason,
	)
	if err != nil {
		return nil, err
	}
	f.FoundAt, _ = time.Parse(time.RFC3339, foundAt)
	f.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
	return &f, nil
}

func (db *DB) UpdateFindingStatus(ctx context.Context, findingID, status string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE findings SET status = ?, updated_at = ? WHERE id = ?`,
		status, now, findingID)
	return err
}

func (db *DB) GetFindingEvidence(ctx context.Context, findingID string) ([]Evidence, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT id, finding_id, type, file_path, hash_sha256, size_bytes, preview, COALESCE(entropy, 0), collected_at
		 FROM evidences WHERE finding_id = ?`, findingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	evs := make([]Evidence, 0, 16)
	for rows.Next() {
		var e Evidence
		var collectedAt string
		if err := rows.Scan(&e.ID, &e.FindingID, &e.Type, &e.FilePath,
			&e.HashSHA256, &e.SizeBytes, &e.Preview, &e.Entropy, &collectedAt); err != nil {
			return nil, err
		}
		e.CollectedAt, _ = time.Parse(time.RFC3339, collectedAt)
		evs = append(evs, e)
	}
	if evs == nil {
		evs = []Evidence{}
	}
	return evs, rows.Err()
}

// ─── Audit Log ───────────────────────────────────────────────────

func (db *DB) AuditLog(ctx context.Context, action, entityType, entityID string, details any) error {
	detailsJSON, _ := json.Marshal(privacy.SanitizeAuditValue(details))
	_, err := db.ExecContext(ctx,
		`INSERT INTO audit_log (id, action, entity_type, entity_id, details, timestamp)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), action, entityType, entityID, string(detailsJSON),
		time.Now().UTC().Format(time.RFC3339),
	)
	return err
}
