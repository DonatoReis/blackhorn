package db

import (
	"context"
	"time"

	"github.com/google/uuid"
)

func (db *DB) InsertEvidence(ctx context.Context, findingID, evidenceType, filePath, hash string, sizeBytes int64, preview string, entropy float64) (*Evidence, error) {
	ev := &Evidence{
		ID:          uuid.NewString(),
		FindingID:   findingID,
		Type:        evidenceType,
		FilePath:    filePath,
		HashSHA256:  hash,
		SizeBytes:   sizeBytes,
		Preview:     preview,
		Entropy:     entropy,
		CollectedAt: time.Now().UTC(),
	}
	_, err := db.ExecContext(ctx, `
		INSERT INTO evidences (id, finding_id, type, file_path, hash_sha256, size_bytes, preview, entropy, collected_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ev.ID, ev.FindingID, ev.Type, ev.FilePath, ev.HashSHA256, ev.SizeBytes,
		ev.Preview, ev.Entropy, ev.CollectedAt.Format(time.RFC3339),
	)
	return ev, err
}
