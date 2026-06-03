package db

import (
	"fmt"
	"strings"
)

func (db *DB) migrate() error {
	for i, stmt := range migrations {
		if _, err := db.Exec(stmt); err != nil {
			return fmt.Errorf("migration statement %d: %w", i, err)
		}
	}
	// Migrações aditivas: ALTER TABLE ignora "duplicate column" silenciosamente.
	for _, stmt := range additiveMigrations {
		if _, err := db.Exec(stmt); err != nil {
			if !strings.Contains(err.Error(), "duplicate column") {
				return fmt.Errorf("additive migration: %w", err)
			}
		}
	}
	return nil
}

var migrations = []string{
	`CREATE TABLE IF NOT EXISTS projects (
		id          TEXT PRIMARY KEY,
		name        TEXT NOT NULL,
		client      TEXT,
		description TEXT,
		color       TEXT,
		created_at  TEXT NOT NULL,
		updated_at  TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS targets (
		id                  TEXT PRIMARY KEY,
		project_id          TEXT NOT NULL,
		raw_input           TEXT NOT NULL,
		type                TEXT NOT NULL,
		normalized_value    TEXT NOT NULL,
		scope_policy        TEXT NOT NULL DEFAULT '{}',
		authorization_note  TEXT,
		created_at          TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS scans (
		id              TEXT PRIMARY KEY,
		target_id       TEXT NOT NULL,
		status          TEXT NOT NULL DEFAULT 'planning',
		profile         TEXT NOT NULL DEFAULT 'standard',
		plan            TEXT NOT NULL DEFAULT '{}',
		started_at      TEXT,
		completed_at    TEXT,
		duration_secs   INTEGER,
		assets_found    INTEGER DEFAULT 0,
		findings_count  INTEGER DEFAULT 0,
		critical_count  INTEGER DEFAULT 0,
		high_count      INTEGER DEFAULT 0,
		medium_count    INTEGER DEFAULT 0,
		low_count       INTEGER DEFAULT 0,
		summary         TEXT,
		error_message   TEXT,
		created_at      TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS scan_jobs (
		id              TEXT PRIMARY KEY,
		scan_id         TEXT NOT NULL,
		module_id       TEXT NOT NULL,
		module_name     TEXT NOT NULL,
		status          TEXT NOT NULL DEFAULT 'queued',
		started_at      TEXT,
		completed_at    TEXT,
		duration_ms     INTEGER,
		outputs_count   INTEGER DEFAULT 0,
		exit_code       INTEGER,
		error_message   TEXT,
		timed_out       INTEGER DEFAULT 0
	)`,
	`CREATE TABLE IF NOT EXISTS assets (
		id          TEXT PRIMARY KEY,
		scan_id     TEXT NOT NULL,
		type        TEXT NOT NULL,
		value       TEXT NOT NULL,
		fingerprint TEXT NOT NULL,
		properties  TEXT DEFAULT '{}',
		criticality REAL DEFAULT 1.0,
		in_scope    INTEGER DEFAULT 1,
		first_seen  TEXT NOT NULL,
		last_seen   TEXT NOT NULL,
		UNIQUE(scan_id, fingerprint)
	)`,
	`CREATE TABLE IF NOT EXISTS asset_relations (
		id          TEXT PRIMARY KEY,
		scan_id     TEXT NOT NULL,
		from_id     TEXT NOT NULL,
		to_id       TEXT NOT NULL,
		relation    TEXT NOT NULL,
		created_at  TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS findings (
		id              TEXT PRIMARY KEY,
		scan_id         TEXT NOT NULL,
		scan_job_id     TEXT,
		asset_id        TEXT,
		type            TEXT NOT NULL DEFAULT 'vulnerability',
		title           TEXT NOT NULL,
		description     TEXT NOT NULL,
		severity        TEXT NOT NULL,
		risk_score      REAL DEFAULT 0,
		confidence      TEXT NOT NULL DEFAULT 'medium',
		cvss_vector     TEXT,
		cve_ids         TEXT DEFAULT '[]',
		cwe_ids         TEXT DEFAULT '[]',
		template_id     TEXT,
		status          TEXT NOT NULL DEFAULT 'open',
		remediation     TEXT,
		"references"    TEXT DEFAULT '[]',
		tags            TEXT DEFAULT '[]',
		module_id       TEXT NOT NULL DEFAULT '',
		found_at        TEXT NOT NULL,
		updated_at      TEXT NOT NULL,
		metadata        TEXT DEFAULT '{}'
	)`,
	`CREATE TABLE IF NOT EXISTS evidences (
		id              TEXT PRIMARY KEY,
		finding_id      TEXT NOT NULL,
		type            TEXT NOT NULL,
		file_path       TEXT NOT NULL,
		hash_sha256     TEXT NOT NULL,
		size_bytes      INTEGER DEFAULT 0,
		preview         TEXT DEFAULT '',
		entropy         REAL DEFAULT 0,
		collected_at    TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS epss_scores (
		cve_id      TEXT PRIMARY KEY,
		score       REAL NOT NULL,
		percentile  REAL NOT NULL,
		updated_at  TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS audit_log (
		id          TEXT PRIMARY KEY,
		action      TEXT NOT NULL,
		entity_type TEXT,
		entity_id   TEXT,
		details     TEXT,
		timestamp   TEXT NOT NULL
	)`,
	`CREATE TRIGGER IF NOT EXISTS audit_log_no_update
		BEFORE UPDATE ON audit_log
		BEGIN
			SELECT RAISE(ABORT, 'audit_log is immutable');
		END`,
	`CREATE TRIGGER IF NOT EXISTS audit_log_no_delete
		BEFORE DELETE ON audit_log
		BEGIN
			SELECT RAISE(ABORT, 'audit_log is immutable');
		END`,
	`CREATE INDEX IF NOT EXISTS idx_scans_target ON scans(target_id)`,
	`CREATE INDEX IF NOT EXISTS idx_assets_scan ON assets(scan_id, type)`,
	`CREATE INDEX IF NOT EXISTS idx_findings_scan ON findings(scan_id, severity, status)`,
	`CREATE INDEX IF NOT EXISTS idx_findings_asset ON findings(asset_id)`,
	`CREATE INDEX IF NOT EXISTS idx_scan_jobs_scan ON scan_jobs(scan_id, status)`,
	// Índices adicionados para eliminar full-table scans em queries frequentes
	`CREATE INDEX IF NOT EXISTS idx_projects_name ON projects(name)`,
	`CREATE INDEX IF NOT EXISTS idx_targets_project ON targets(project_id)`,
	`CREATE INDEX IF NOT EXISTS idx_findings_status ON findings(status)`,
	`CREATE INDEX IF NOT EXISTS idx_evidences_finding ON evidences(finding_id)`,
	`CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_id, entity_type)`,
}

// additiveMigrations são executadas com tolerância a "duplicate column" para
// permitir que o banco evolua sem recriar tabelas existentes.
var additiveMigrations = []string{
	// findings v2 — notas, tags customizadas, motivo de status
	`ALTER TABLE findings ADD COLUMN notes TEXT DEFAULT ''`,
	`ALTER TABLE findings ADD COLUMN custom_tags TEXT DEFAULT '[]'`,
	`ALTER TABLE findings ADD COLUMN status_reason TEXT DEFAULT ''`,
	// scan_jobs v2 — skip reason, stderr preview, binário resolvido
	`ALTER TABLE scan_jobs ADD COLUMN skip_reason TEXT DEFAULT ''`,
	`ALTER TABLE scan_jobs ADD COLUMN stderr_preview TEXT DEFAULT ''`,
	`ALTER TABLE scan_jobs ADD COLUMN stdout_preview TEXT DEFAULT ''`,
	`ALTER TABLE scan_jobs ADD COLUMN resolved_binary TEXT DEFAULT ''`,
	`ALTER TABLE scan_jobs ADD COLUMN stdin_lines_count INTEGER DEFAULT 0`,
	`ALTER TABLE scan_jobs ADD COLUMN command_preview TEXT DEFAULT ''`,
	`ALTER TABLE scan_jobs ADD COLUMN process_id INTEGER DEFAULT 0`,
	// tool_versions — cache de versão e path resolvido por ferramenta
	`CREATE TABLE IF NOT EXISTS tool_versions (
		id            TEXT PRIMARY KEY,
		version       TEXT NOT NULL DEFAULT '',
		resolved_at   TEXT NOT NULL,
		resolved_path TEXT NOT NULL DEFAULT ''
	)`,
	// report_history — histórico de relatórios gerados
	`CREATE TABLE IF NOT EXISTS report_history (
		id          TEXT PRIMARY KEY,
		scan_id     TEXT NOT NULL,
		format      TEXT NOT NULL,
		report_type TEXT NOT NULL DEFAULT 'technical',
		file_path   TEXT NOT NULL,
		size_bytes  INTEGER DEFAULT 0,
		created_at  TEXT NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS idx_report_history_scan ON report_history(scan_id)`,
	`CREATE INDEX IF NOT EXISTS idx_findings_module ON findings(module_id)`,
	`CREATE INDEX IF NOT EXISTS idx_findings_risk ON findings(scan_id, risk_score)`,
	// evidences v2 — densidade/entropia simples para priorizar fragmentos anômalos.
	`ALTER TABLE evidences ADD COLUMN entropy REAL DEFAULT 0`,
	// module_timeouts — timeout configurável por módulo (em segundos)
	`CREATE TABLE IF NOT EXISTS module_timeouts (
		module_id   TEXT PRIMARY KEY,
		timeout_sec INTEGER NOT NULL DEFAULT 300
	)`,
	// module_settings — parâmetros e tokens configurados pelo usuário por módulo.
	`CREATE TABLE IF NOT EXISTS module_settings (
		module_id    TEXT PRIMARY KEY,
		options_json TEXT NOT NULL DEFAULT '{}',
		secrets_json TEXT NOT NULL DEFAULT '{}',
		updated_at   TEXT NOT NULL
	)`,
	// scan_disabled_modules — módulos desabilitados manualmente por scan
	`CREATE TABLE IF NOT EXISTS scan_disabled_modules (
		scan_id   TEXT NOT NULL,
		module_id TEXT NOT NULL,
		PRIMARY KEY (scan_id, module_id)
	)`,
	// scan_runtime_settings — opções aplicadas no momento de iniciar o scan.
	`CREATE TABLE IF NOT EXISTS scan_runtime_settings (
		scan_id            TEXT PRIMARY KEY,
		rate_limit_per_sec INTEGER DEFAULT 0
	)`,
}
