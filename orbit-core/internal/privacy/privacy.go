package privacy

import (
	"crypto/sha256"
	"fmt"
	"strings"
)

// Fingerprint returns a stable, short hash for operational logs and audit details
// that need correlation without storing the original sensitive value.
func Fingerprint(kind, value string) string {
	normalized := strings.ToLower(strings.TrimSpace(value))
	if normalized == "" {
		return ""
	}
	h := sha256.Sum256([]byte(kind + ":" + normalized))
	return fmt.Sprintf("%x", h[:8])
}
