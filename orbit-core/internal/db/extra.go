package db

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/google/uuid"
)

type ModuleSettings struct {
	Options map[string]any    `json:"options"`
	Secrets map[string]string `json:"secrets"`
}

// EnsureDefaultProject retorna ou cria o projeto default.
func (db *DB) EnsureDefaultProject(ctx context.Context) (*Project, error) {
	row := db.QueryRowContext(ctx, `SELECT id, name, created_at, updated_at FROM projects WHERE name = 'Default' LIMIT 1`)
	var p Project
	var createdAt, updatedAt string
	err := row.Scan(&p.ID, &p.Name, &createdAt, &updatedAt)
	if err == nil {
		p.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		p.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		return &p, nil
	}
	return db.CreateProject(ctx, "Default", nil, nil)
}

// SetScanPlan atualiza o JSON do plano de execução de um scan.
func (db *DB) SetScanPlan(ctx context.Context, scanID, planJSON string) error {
	_, err := db.ExecContext(ctx, `UPDATE scans SET plan = ? WHERE id = ?`, planJSON, scanID)
	return err
}

// UpdateFindingStatusWithReason atualiza status e motivo de um finding.
func (db *DB) UpdateFindingStatusWithReason(ctx context.Context, findingID, status, reason string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE findings SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?`,
		status, reason, now, findingID)
	return err
}

// UpdateFindingNotes atualiza as notas de um finding.
func (db *DB) UpdateFindingNotes(ctx context.Context, findingID, notes string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE findings SET notes = ?, updated_at = ? WHERE id = ?`,
		notes, now, findingID)
	return err
}

// UpdateFindingCustomTags atualiza as tags customizadas de um finding.
func (db *DB) UpdateFindingCustomTags(ctx context.Context, findingID, tagsJSON string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE findings SET custom_tags = ?, updated_at = ? WHERE id = ?`,
		tagsJSON, now, findingID)
	return err
}

// GetScanJob retorna um scan_job com todos os campos incluindo os novos.
func (db *DB) GetScanJob(ctx context.Context, jobID string) (*ScanJob, error) {
	row := db.QueryRowContext(ctx, `
		SELECT id, scan_id, module_id, module_name, status,
		       started_at, completed_at, duration_ms, outputs_count,
		       exit_code, error_message, timed_out,
		       COALESCE(skip_reason,''), COALESCE(stderr_preview,''),
		       COALESCE(stdout_preview,''), COALESCE(resolved_binary,''),
		       COALESCE(stdin_lines_count,0), COALESCE(command_preview,''),
		       COALESCE(process_id,0)
		FROM scan_jobs WHERE id = ?`, jobID)
	return scanJobFromRow(row.Scan)
}

// GetScanJobs retorna os jobs de um scan com limite padrão.
func (db *DB) GetScanJobs(ctx context.Context, scanID string) ([]ScanJob, error) {
	return db.GetScanJobsPage(ctx, scanID, 0, 0)
}

func (db *DB) GetScanJobsPage(ctx context.Context, scanID string, limit, offset int) ([]ScanJob, error) {
	if limit <= 0 {
		limit = 100
	}
	if limit > 1000 {
		limit = 1000
	}
	if offset < 0 {
		offset = 0
	}
	rows, err := db.QueryContext(ctx, `
		SELECT id, scan_id, module_id, module_name, status,
		       started_at, completed_at, duration_ms, outputs_count,
		       exit_code, error_message, timed_out,
		       COALESCE(skip_reason,''), COALESCE(stderr_preview,''),
		       COALESCE(stdout_preview,''), COALESCE(resolved_binary,''),
		       COALESCE(stdin_lines_count,0), COALESCE(command_preview,''),
		       COALESCE(process_id,0)
		FROM scan_jobs WHERE scan_id = ? ORDER BY started_at ASC LIMIT ? OFFSET ?`,
		scanID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	jobs := make([]ScanJob, 0, 32)
	for rows.Next() {
		j, err := scanJobFromRow(rows.Scan)
		if err != nil {
			return nil, err
		}
		jobs = append(jobs, *j)
	}
	if jobs == nil {
		jobs = []ScanJob{}
	}
	return jobs, rows.Err()
}

type rowScanner func(dest ...any) error

func scanJobFromRow(scan rowScanner) (*ScanJob, error) {
	var j ScanJob
	var startedAt, completedAt *string
	var timedOutInt int
	err := scan(
		&j.ID, &j.ScanID, &j.ModuleID, &j.ModuleName, &j.Status,
		&startedAt, &completedAt, &j.DurationMs, &j.OutputsCount,
		&j.ExitCode, &j.ErrorMessage, &timedOutInt,
		&j.SkipReason, &j.StderrPreview, &j.StdoutPreview,
		&j.ResolvedBinary, &j.StdinLinesCount, &j.CommandPreview, &j.ProcessID,
	)
	if err != nil {
		return nil, err
	}
	j.TimedOut = timedOutInt == 1
	if startedAt != nil {
		t, _ := time.Parse(time.RFC3339, *startedAt)
		j.StartedAt = &t
	}
	if completedAt != nil {
		t, _ := time.Parse(time.RFC3339, *completedAt)
		j.CompletedAt = &t
	}
	return &j, nil
}

// CreateScanJob cria um job de módulo no banco.
func (db *DB) CreateScanJob(ctx context.Context, scanID, moduleID, moduleName string) (*ScanJob, error) {
	j := &ScanJob{
		ID:         uuid.NewString(),
		ScanID:     scanID,
		ModuleID:   moduleID,
		ModuleName: moduleName,
		Status:     "queued",
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO scan_jobs (id, scan_id, module_id, module_name, status) VALUES (?, ?, ?, ?, ?)`,
		j.ID, j.ScanID, j.ModuleID, j.ModuleName, j.Status)
	return j, err
}

// SetJobStarted marca o início de execução de um job.
func (db *DB) SetJobStarted(ctx context.Context, jobID string) error {
	_, err := db.ExecContext(ctx,
		`UPDATE scan_jobs SET status = 'running', started_at = ? WHERE id = ?`,
		time.Now().UTC().Format(time.RFC3339), jobID)
	return err
}

// SetJobSkipped registra um job como skipped com motivo.
func (db *DB) SetJobSkipped(ctx context.Context, jobID, reason string, durationMs int) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := db.ExecContext(ctx,
		`UPDATE scan_jobs SET status = 'skipped', skip_reason = ?, completed_at = ?, duration_ms = ? WHERE id = ?`,
		reason, now, durationMs, jobID)
	return err
}

// UpdateJobStatus atualiza o status final de um job com todos os detalhes.
func (db *DB) UpdateJobStatus(ctx context.Context, jobID, status string, exitCode *int, errMsg *string, timedOut bool, outputsCount, durationMs int) error {
	now := time.Now().UTC().Format(time.RFC3339)
	timedOutInt := 0
	if timedOut {
		timedOutInt = 1
	}
	_, err := db.ExecContext(ctx,
		`UPDATE scan_jobs SET status = ?, completed_at = ?, exit_code = ?, error_message = ?,
		 timed_out = ?, outputs_count = ?, duration_ms = ? WHERE id = ?`,
		status, now, exitCode, errMsg, timedOutInt, outputsCount, durationMs, jobID)
	return err
}

// UpdateJobStatusFull inclui previews de saída, binário, comando e PID.
func (db *DB) UpdateJobStatusFull(ctx context.Context, jobID, status string,
	exitCode *int, errMsg *string, timedOut bool,
	outputsCount, durationMs int,
	stderrPreview, stdoutPreview, resolvedBinary string, stdinLinesCount int,
	commandPreview string, processID int,
) error {
	now := time.Now().UTC().Format(time.RFC3339)
	timedOutInt := 0
	if timedOut {
		timedOutInt = 1
	}
	_, err := db.ExecContext(ctx,
		`UPDATE scan_jobs
		 SET status = ?, completed_at = ?, exit_code = ?, error_message = ?,
		     timed_out = ?, outputs_count = ?, duration_ms = ?,
		     stderr_preview = ?, stdout_preview = ?, resolved_binary = ?,
		     stdin_lines_count = ?, command_preview = ?, process_id = ?
		 WHERE id = ?`,
		status, now, exitCode, errMsg, timedOutInt, outputsCount, durationMs,
		stderrPreview, stdoutPreview, resolvedBinary, stdinLinesCount,
		commandPreview, processID, jobID)
	return err
}

// RecoverInterruptedScans finaliza scans deixados em execução por um processo
// orbit-core anterior. Ao reiniciar o core, não existe mais runner responsável
// por esses jobs, então mantê-los como running deixa a UI presa.
func (db *DB) RecoverInterruptedScans(ctx context.Context) (int64, int64, error) {
	now := time.Now().UTC().Format(time.RFC3339)
	message := "scan interrupted because orbit-core restarted"

	jobRes, err := db.ExecContext(ctx, `
		UPDATE scan_jobs
		SET status = CASE WHEN status = 'queued' THEN 'skipped' ELSE 'failed' END,
		    completed_at = ?,
		    duration_ms = CASE
		      WHEN started_at IS NOT NULL THEN MAX(CAST((julianday(?) - julianday(started_at)) * 86400000 AS INTEGER), 0)
		      ELSE 0
		    END,
		    error_message = CASE WHEN status = 'running' THEN ? ELSE error_message END
		WHERE status IN ('running', 'queued')
		  AND scan_id IN (SELECT id FROM scans WHERE status = 'running')
	`, now, now, message)
	if err != nil {
		return 0, 0, err
	}

	scanRes, err := db.ExecContext(ctx, `
		UPDATE scans
		SET status = 'failed',
		    completed_at = ?,
		    duration_secs = CASE
		      WHEN started_at IS NOT NULL THEN MAX(CAST((julianday(?) - julianday(started_at)) * 86400 AS INTEGER), 0)
		      ELSE 0
		    END,
		    error_message = ?
		WHERE status = 'running'
	`, now, now, message)
	if err != nil {
		return 0, 0, err
	}

	jobs, _ := jobRes.RowsAffected()
	scans, _ := scanRes.RowsAffected()
	return scans, jobs, nil
}

// UpsertToolVersion salva ou atualiza versão e path resolvido de uma ferramenta.
func (db *DB) UpsertToolVersion(ctx context.Context, toolID, version, resolvedPath string) error {
	_, err := db.ExecContext(ctx,
		`INSERT INTO tool_versions (id, version, resolved_at, resolved_path)
		 VALUES (?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET version = excluded.version, resolved_at = excluded.resolved_at, resolved_path = excluded.resolved_path`,
		toolID, version, time.Now().UTC().Format(time.RFC3339), resolvedPath)
	return err
}

// GetToolVersions retorna versões e paths resolvidos de todas as ferramentas.
func (db *DB) GetToolVersions(ctx context.Context) (map[string]ToolVersion, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT id, version, resolved_at, resolved_path FROM tool_versions`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string]ToolVersion, 32)
	for rows.Next() {
		var v ToolVersion
		var resolvedAt string
		if err := rows.Scan(&v.ID, &v.Version, &resolvedAt, &v.ResolvedPath); err != nil {
			return nil, err
		}
		v.ResolvedAt, _ = time.Parse(time.RFC3339, resolvedAt)
		result[v.ID] = v
	}
	return result, rows.Err()
}

// InsertReportHistory registra um relatório gerado no histórico.
func (db *DB) InsertReportHistory(ctx context.Context, scanID, format, reportType, filePath string, sizeBytes int64) error {
	_, err := db.ExecContext(ctx,
		`INSERT INTO report_history (id, scan_id, format, report_type, file_path, size_bytes, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		uuid.NewString(), scanID, format, reportType, filePath, sizeBytes,
		time.Now().UTC().Format(time.RFC3339))
	return err
}

// GetReportHistory retorna o histórico de relatórios de um scan.
func (db *DB) GetReportHistory(ctx context.Context, scanID string) ([]ReportHistory, error) {
	return db.GetReportHistoryPage(ctx, scanID, 50, 0)
}

func (db *DB) GetReportHistoryPage(ctx context.Context, scanID string, limit, offset int) ([]ReportHistory, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	rows, err := db.QueryContext(ctx,
		`SELECT id, scan_id, format, report_type, file_path, size_bytes, created_at
		 FROM report_history WHERE scan_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
		scanID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []ReportHistory
	for rows.Next() {
		var h ReportHistory
		var createdAt string
		if err := rows.Scan(&h.ID, &h.ScanID, &h.Format, &h.ReportType,
			&h.FilePath, &h.SizeBytes, &createdAt); err != nil {
			return nil, err
		}
		h.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		result = append(result, h)
	}
	if result == nil {
		result = []ReportHistory{}
	}
	return result, rows.Err()
}

// FindDuplicateFinding verifica se já existe um finding com o mesmo título+módulo+host no scan.
// Retorna o ID do finding existente se duplicado, ou "" se é novo.
// Dedup avançado: aceita mesmo título de módulos diferentes se host for idêntico e severity igual.
func (db *DB) FindDuplicateFinding(ctx context.Context, scanID, moduleID, title, host string) (string, error) {
	var existingID string
	// Dedup estrito: mesmo módulo, título e host
	err := db.QueryRowContext(ctx,
		`SELECT f.id FROM findings f
		 WHERE f.scan_id = ? AND f.module_id = ? AND f.title = ?
		   AND (f.metadata LIKE ? OR ? = '')
		 LIMIT 1`,
		scanID, moduleID, title, "%"+host+"%", host,
	).Scan(&existingID)
	if err == nil {
		return existingID, nil
	}
	// Dedup cruzado: qualquer módulo com mesmo título exato e host igual (evita duplicar nuclei templates)
	if host != "" {
		err = db.QueryRowContext(ctx,
			`SELECT f.id FROM findings f
			 WHERE f.scan_id = ? AND f.title = ?
			   AND f.metadata LIKE ?
			 LIMIT 1`,
			scanID, title, "%"+host+"%",
		).Scan(&existingID)
		if err == nil {
			return existingID, nil
		}
	}
	return "", nil
}

// SetDisabledModules registra módulos desabilitados pelo usuário para um scan.
func (db *DB) SetDisabledModules(ctx context.Context, scanID string, moduleIDs []string) error {
	// Remove entradas anteriores e reinsere
	if _, err := db.ExecContext(ctx, `DELETE FROM scan_disabled_modules WHERE scan_id = ?`, scanID); err != nil {
		return err
	}
	seen := make(map[string]bool, len(moduleIDs))
	for _, mid := range moduleIDs {
		mid = strings.TrimSpace(mid)
		if mid == "" || seen[mid] {
			continue
		}
		seen[mid] = true
		if _, err := db.ExecContext(ctx,
			`INSERT OR IGNORE INTO scan_disabled_modules (scan_id, module_id) VALUES (?, ?)`,
			scanID, mid); err != nil {
			return err
		}
	}
	return nil
}

// GetDisabledModules retorna os módulos desabilitados de um scan.
func (db *DB) GetDisabledModules(ctx context.Context, scanID string) (map[string]bool, error) {
	rows, err := db.QueryContext(ctx, `SELECT module_id FROM scan_disabled_modules WHERE scan_id = ?`, scanID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string]bool, 8)
	for rows.Next() {
		var mid string
		if err := rows.Scan(&mid); err != nil {
			return nil, err
		}
		result[mid] = true
	}
	return result, rows.Err()
}

// GetModuleTimeout retorna o timeout configurado para um módulo (em segundos).
// Retorna 0 se não houver override, deixando o runner usar o timeout do módulo.
func (db *DB) GetModuleTimeout(ctx context.Context, moduleID string) int {
	var t int
	err := db.QueryRowContext(ctx,
		`SELECT timeout_sec FROM module_timeouts WHERE module_id = ?`, moduleID).Scan(&t)
	if err != nil || t <= 0 {
		return 0
	}
	return t
}

// SetModuleTimeout define o timeout de um módulo em segundos.
func (db *DB) SetModuleTimeout(ctx context.Context, moduleID string, timeoutSec int) error {
	if timeoutSec <= 0 {
		_, err := db.ExecContext(ctx, `DELETE FROM module_timeouts WHERE module_id = ?`, moduleID)
		return err
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO module_timeouts (module_id, timeout_sec) VALUES (?, ?)
		 ON CONFLICT(module_id) DO UPDATE SET timeout_sec = excluded.timeout_sec`,
		moduleID, timeoutSec)
	return err
}

// ReplaceModuleTimeouts substitui todos os overrides de timeout em uma transação.
// Valores <= 0 são ignorados, preservando o timeout padrão do módulo.
func (db *DB) ReplaceModuleTimeouts(ctx context.Context, timeouts map[string]int) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `DELETE FROM module_timeouts`); err != nil {
		return err
	}

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO module_timeouts (module_id, timeout_sec) VALUES (?, ?)
		ON CONFLICT(module_id) DO UPDATE SET timeout_sec = excluded.timeout_sec`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for moduleID, timeoutSec := range timeouts {
		moduleID = strings.TrimSpace(moduleID)
		if moduleID == "" || timeoutSec <= 0 {
			continue
		}
		if _, err := stmt.ExecContext(ctx, moduleID, timeoutSec); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// GetAllModuleTimeouts retorna mapa moduleID→timeout para todos os módulos configurados.
func (db *DB) GetAllModuleTimeouts(ctx context.Context) (map[string]int, error) {
	rows, err := db.QueryContext(ctx, `SELECT module_id, timeout_sec FROM module_timeouts`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string]int, 32)
	for rows.Next() {
		var modID string
		var t int
		if err := rows.Scan(&modID, &t); err != nil {
			return nil, err
		}
		result[modID] = t
	}
	return result, rows.Err()
}

func (db *DB) GetAllModuleSettings(ctx context.Context) (map[string]ModuleSettings, error) {
	rows, err := db.QueryContext(ctx, `SELECT module_id, options_json, secrets_json FROM module_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string]ModuleSettings, 16)
	for rows.Next() {
		var moduleID, optionsJSON, secretsJSON string
		if err := rows.Scan(&moduleID, &optionsJSON, &secretsJSON); err != nil {
			return nil, err
		}
		settings := ModuleSettings{
			Options: map[string]any{},
			Secrets: map[string]string{},
		}
		if strings.TrimSpace(optionsJSON) != "" {
			_ = json.Unmarshal([]byte(optionsJSON), &settings.Options)
		}
		if strings.TrimSpace(secretsJSON) != "" {
			_ = json.Unmarshal([]byte(secretsJSON), &settings.Secrets)
		}
		if settings.Options == nil {
			settings.Options = map[string]any{}
		}
		if settings.Secrets == nil {
			settings.Secrets = map[string]string{}
		}
		result[moduleID] = settings
	}
	return result, rows.Err()
}

func (db *DB) SetModuleSettings(ctx context.Context, moduleID string, options map[string]any, secrets map[string]string) error {
	moduleID = strings.TrimSpace(moduleID)
	if moduleID == "" {
		return nil
	}
	if options == nil {
		options = map[string]any{}
	}
	if secrets == nil {
		secrets = map[string]string{}
	}
	for key, value := range secrets {
		if strings.TrimSpace(value) == "" {
			delete(secrets, key)
		}
	}
	if len(options) == 0 && len(secrets) == 0 {
		_, err := db.ExecContext(ctx, `DELETE FROM module_settings WHERE module_id = ?`, moduleID)
		return err
	}
	optionsJSON, err := json.Marshal(options)
	if err != nil {
		return err
	}
	secretsJSON, err := json.Marshal(secrets)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO module_settings (module_id, options_json, secrets_json, updated_at)
		VALUES (?, ?, ?, ?)
		ON CONFLICT(module_id) DO UPDATE SET
			options_json = excluded.options_json,
			secrets_json = excluded.secrets_json,
			updated_at = excluded.updated_at`,
		moduleID, string(optionsJSON), string(secretsJSON), time.Now().UTC().Format(time.RFC3339))
	return err
}

func (db *DB) SetScanRateLimit(ctx context.Context, scanID string, rateLimitPerSec int) error {
	if rateLimitPerSec < 0 {
		rateLimitPerSec = 0
	}
	_, err := db.ExecContext(ctx,
		`INSERT INTO scan_runtime_settings (scan_id, rate_limit_per_sec) VALUES (?, ?)
		 ON CONFLICT(scan_id) DO UPDATE SET rate_limit_per_sec = excluded.rate_limit_per_sec`,
		scanID, rateLimitPerSec)
	return err
}

func (db *DB) GetScanRateLimit(ctx context.Context, scanID string) int {
	var limit int
	err := db.QueryRowContext(ctx,
		`SELECT rate_limit_per_sec FROM scan_runtime_settings WHERE scan_id = ?`, scanID).Scan(&limit)
	if err != nil {
		return 0
	}
	return limit
}

// GetAuditLog retorna os eventos de audit_log de um scan com limite padrão.
func (db *DB) GetAuditLog(ctx context.Context, entityID string, limit int) ([]map[string]any, error) {
	return db.GetAuditLogPage(ctx, entityID, limit, 0)
}

func (db *DB) GetAuditLogPage(ctx context.Context, entityID string, limit, offset int) ([]map[string]any, error) {
	if limit <= 0 {
		limit = 100
	}
	if limit > 1000 {
		limit = 1000
	}
	if offset < 0 {
		offset = 0
	}
	rows, err := db.QueryContext(ctx,
		`SELECT action, entity_type, entity_id, details, timestamp
		 FROM audit_log WHERE entity_id = ? ORDER BY timestamp ASC LIMIT ? OFFSET ?`,
		entityID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []map[string]any
	for rows.Next() {
		var action, entityType, entityIDVal, details, timestamp string
		if err := rows.Scan(&action, &entityType, &entityIDVal, &details, &timestamp); err != nil {
			return nil, err
		}
		result = append(result, map[string]any{
			"action":      action,
			"entity_type": entityType,
			"entity_id":   entityIDVal,
			"details":     details,
			"timestamp":   timestamp,
		})
	}
	if result == nil {
		result = []map[string]any{}
	}
	return result, rows.Err()
}
