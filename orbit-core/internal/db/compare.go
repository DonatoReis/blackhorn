package db

import (
	"context"
	"database/sql"
	"time"
)

func compareLimit(limit int) int {
	if limit <= 0 {
		return 200
	}
	if limit > 1000 {
		return 1000
	}
	return limit
}

func (db *DB) CountFindings(ctx context.Context, scanID string) (int, error) {
	var count int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM findings WHERE scan_id = ?`, scanID).Scan(&count)
	return count, err
}

func (db *DB) CountAssets(ctx context.Context, scanID string) (int, error) {
	var count int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM assets WHERE scan_id = ?`, scanID).Scan(&count)
	return count, err
}

func (db *DB) FindingsAbsentFromScan(ctx context.Context, sourceScanID, comparisonScanID string, limit int) ([]Finding, error) {
	rows, err := db.QueryContext(ctx, `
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
		  AND NOT EXISTS (
		    SELECT 1
		    FROM findings other
		    LEFT JOIN assets other_asset ON other_asset.id = other.asset_id
		    WHERE other.scan_id = ?
		      AND other.title = f.title
		      AND COALESCE(other_asset.value, '') = COALESCE(a.value, '')
		  )
		GROUP BY f.id
		ORDER BY f.risk_score DESC, f.severity ASC
		LIMIT ?`,
		sourceScanID, comparisonScanID, compareLimit(limit),
	)
	if err != nil {
		return nil, err
	}
	return scanFindingRows(rows)
}

func (db *DB) AssetsAbsentFromScan(ctx context.Context, sourceScanID, comparisonScanID string, limit int) ([]Asset, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT a.id, a.scan_id, a.type, a.value, a.fingerprint, a.properties,
		       a.criticality, a.in_scope, a.first_seen, a.last_seen
		FROM assets a
		WHERE a.scan_id = ?
		  AND NOT EXISTS (
		    SELECT 1 FROM assets other
		    WHERE other.scan_id = ? AND other.value = a.value
		  )
		ORDER BY a.type, a.value
		LIMIT ?`,
		sourceScanID, comparisonScanID, compareLimit(limit),
	)
	if err != nil {
		return nil, err
	}
	return scanAssetRows(rows)
}

func scanFindingRows(rows *sql.Rows) ([]Finding, error) {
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

func scanAssetRows(rows *sql.Rows) ([]Asset, error) {
	defer rows.Close()

	assets := make([]Asset, 0, 128)
	for rows.Next() {
		var a Asset
		var firstSeen, lastSeen string
		var inScopeInt int
		if err := rows.Scan(&a.ID, &a.ScanID, &a.Type, &a.Value, &a.Fingerprint,
			&a.Properties, &a.Criticality, &inScopeInt, &firstSeen, &lastSeen); err != nil {
			return nil, err
		}
		a.InScope = inScopeInt == 1
		a.FirstSeen, _ = time.Parse(time.RFC3339, firstSeen)
		a.LastSeen, _ = time.Parse(time.RFC3339, lastSeen)
		assets = append(assets, a)
	}
	if assets == nil {
		assets = []Asset{}
	}
	return assets, rows.Err()
}
