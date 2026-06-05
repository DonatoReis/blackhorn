package privacy

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

const Redacted = "[redacted]"

const (
	maxAuditSanitizeDepth = 8
	maxAuditCollectionLen = 128
	maxEventStringBytes   = 8 * 1024
)

var (
	authorizationSecretRe = regexp.MustCompile(`(?i)\bauthorization\b(\s*[:=]\s*)(?:bearer\s+)?[^\s,'"]+`)
	bearerTokenRe         = regexp.MustCompile(`(?i)\b(bearer\s+)[a-z0-9._~+/=-]+`)
	urlCredentialRe       = regexp.MustCompile(`(?i)\b([a-z][a-z0-9+.-]*://)[^/\s:@'"]+:[^@\s/'"]+@`)
	querySecretRe         = regexp.MustCompile(`(?i)([?&](?:token|api[_-]?key|secret|password|passwd|access_token|refresh_token|authorization)=)[^&\s'"]+`)
	assignSecretRe        = regexp.MustCompile(`(?i)\b(token|api[_-]?key|apikey|secret|password|passwd|private[_-]?key)\b(\s*[:=]\s*)[^\s,'"]+`)
	commonSecretRe        = regexp.MustCompile(`(?i)\b(?:ghp[_-]|github_pat[_-]|glpat-|xox[baprs]?[-_])[a-z0-9_/-]{12,}\b`)
	jwtRe                 = regexp.MustCompile(`\beyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}\b`)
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

// SanitizeText masks common credential shapes before values are logged,
// emitted as previews, or persisted in audit metadata.
func SanitizeText(value string) string {
	if value == "" {
		return ""
	}
	value = authorizationSecretRe.ReplaceAllString(value, `authorization${1}`+Redacted)
	value = bearerTokenRe.ReplaceAllString(value, `${1}`+Redacted)
	value = urlCredentialRe.ReplaceAllString(value, `${1}`+Redacted+`@`)
	value = querySecretRe.ReplaceAllString(value, `${1}`+Redacted)
	value = assignSecretRe.ReplaceAllString(value, `${1}${2}`+Redacted)
	value = commonSecretRe.ReplaceAllString(value, Redacted)
	value = jwtRe.ReplaceAllString(value, Redacted)
	return value
}

// SanitizeAuditValue recursively masks sensitive strings and sensitive-keyed
// values before audit details are persisted.
func SanitizeAuditValue(value any) any {
	return sanitizeValue(value, 0, 0)
}

// SanitizeEventValue recursively masks sensitive strings and sensitive-keyed
// values before transient event payloads are emitted to the UI.
func SanitizeEventValue(value any) any {
	return sanitizeValue(value, 0, maxEventStringBytes)
}

func sanitizeValue(value any, depth int, maxStringBytes int) any {
	if depth > maxAuditSanitizeDepth {
		return Redacted
	}
	switch v := value.(type) {
	case nil:
		return nil
	case string:
		return boundedSanitizedText(v, maxStringBytes)
	case bool, int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		return v
	case []string:
		out := make([]string, 0, min(len(v), maxAuditCollectionLen))
		for i, item := range v {
			if i >= maxAuditCollectionLen {
				out = append(out, Redacted)
				break
			}
			out = append(out, boundedSanitizedText(item, maxStringBytes))
		}
		return out
	case []any:
		out := make([]any, 0, min(len(v), maxAuditCollectionLen))
		for i, item := range v {
			if i >= maxAuditCollectionLen {
				out = append(out, Redacted)
				break
			}
			out = append(out, sanitizeValue(item, depth+1, maxStringBytes))
		}
		return out
	case map[string]string:
		out := make(map[string]string, min(len(v), maxAuditCollectionLen))
		count := 0
		for key, item := range v {
			if count >= maxAuditCollectionLen {
				out["_truncated"] = "true"
				break
			}
			if isSensitiveKey(key) {
				out[key] = Redacted
			} else {
				out[key] = boundedSanitizedText(item, maxStringBytes)
			}
			count++
		}
		return out
	case map[string]any:
		return sanitizeMap(v, depth, maxStringBytes)
	default:
		decoded, err := marshalToUntypedJSON(v)
		if err != nil {
			return boundedSanitizedText(fmt.Sprint(v), maxStringBytes)
		}
		return sanitizeValue(decoded, depth+1, maxStringBytes)
	}
}

func sanitizeMap(values map[string]any, depth int, maxStringBytes int) map[string]any {
	out := make(map[string]any, min(len(values), maxAuditCollectionLen))
	count := 0
	for key, item := range values {
		if count >= maxAuditCollectionLen {
			out["_truncated"] = true
			break
		}
		if isSensitiveKey(key) {
			out[key] = Redacted
		} else {
			out[key] = sanitizeValue(item, depth+1, maxStringBytes)
		}
		count++
	}
	return out
}

func boundedSanitizedText(value string, maxBytes int) string {
	safe := SanitizeText(value)
	if maxBytes <= 0 || len(safe) <= maxBytes {
		return safe
	}
	return truncateUTF8Bytes(safe, maxBytes)
}

func truncateUTF8Bytes(value string, maxBytes int) string {
	const ellipsis = "…"
	if maxBytes <= 0 || len(value) <= maxBytes {
		return value
	}
	if maxBytes <= len(ellipsis) {
		return value[:maxBytes]
	}
	cutoff := maxBytes - len(ellipsis)
	cut := 0
	for idx := range value {
		if idx > cutoff {
			break
		}
		cut = idx
	}
	if cut == 0 {
		return ellipsis
	}
	return value[:cut] + ellipsis
}

func marshalToUntypedJSON(value any) (any, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	var decoded any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return nil, err
	}
	return decoded, nil
}

func isSensitiveKey(key string) bool {
	normalized := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(key, "-", "_"), " ", "_"))
	for _, marker := range []string{
		"token",
		"secret",
		"password",
		"passwd",
		"api_key",
		"apikey",
		"authorization",
		"credential",
		"private_key",
		"access_token",
		"refresh_token",
		"cookie",
	} {
		if strings.Contains(normalized, marker) {
			return true
		}
	}
	return false
}
