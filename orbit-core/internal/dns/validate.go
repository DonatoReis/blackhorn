package dns

import (
	"errors"
	"net"
	"net/netip"
	"net/url"
	"strings"
)

const maxDomainLength = 253
const (
	ValidationEmpty             = "validation.empty"
	ValidationInvalidURL        = "validation.invalidUrl"
	ValidationRemoveCredentials = "validation.removeCredentials"
	ValidationIPUnsupported     = "validation.ipUnsupported"
	ValidationTooLong           = "validation.tooLong"
	ValidationMissingDot        = "validation.missingDot"
	ValidationEmptyLabel        = "validation.emptyLabel"
	ValidationLabelTooLong      = "validation.labelTooLong"
	ValidationLabelHyphen       = "validation.labelHyphen"
	ValidationInvalidCharacters = "validation.invalidCharacters"
)

func NormalizeDomain(input string) (string, error) {
	raw := strings.TrimSpace(input)
	if raw == "" {
		return "", errors.New(ValidationEmpty)
	}

	host := raw
	if strings.Contains(raw, "://") {
		parsed, err := url.Parse(raw)
		if err != nil || parsed.Host == "" {
			return "", errors.New(ValidationInvalidURL)
		}
		host = parsed.Host
	} else {
		host = strings.TrimPrefix(host, "//")
		if idx := strings.IndexAny(host, "/?#"); idx >= 0 {
			host = host[:idx]
		}
	}

	host = strings.TrimSpace(strings.ToLower(host))
	host = strings.TrimSuffix(host, ".")
	if host == "" {
		return "", errors.New(ValidationEmpty)
	}
	if strings.Contains(host, "@") {
		return "", errors.New(ValidationRemoveCredentials)
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = strings.Trim(h, "[]")
	}
	if strings.Contains(host, ":") {
		return "", errors.New(ValidationIPUnsupported)
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return "", errors.New(ValidationIPUnsupported)
	}
	if len(host) > maxDomainLength {
		return "", errors.New(ValidationTooLong)
	}

	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return "", errors.New(ValidationMissingDot)
	}
	for _, label := range labels {
		if err := validateLabel(label); err != nil {
			return "", err
		}
	}
	return host, nil
}

func normalizeRecordType(recordType string) string {
	switch strings.ToUpper(strings.TrimSpace(recordType)) {
	case "AAAA":
		return "AAAA"
	default:
		return "A"
	}
}

func normalizeTimeoutMs(timeoutMs int) int {
	if timeoutMs <= 0 {
		return 3000
	}
	if timeoutMs < 500 {
		return 500
	}
	if timeoutMs > 10_000 {
		return 10_000
	}
	return timeoutMs
}

func normalizeQueries(queries int) int {
	if queries <= 0 {
		return 5
	}
	if queries > 20 {
		return 20
	}
	return queries
}

func validateLabel(label string) error {
	if label == "" {
		return errors.New(ValidationEmptyLabel)
	}
	if len(label) > 63 {
		return errors.New(ValidationLabelTooLong)
	}
	if label[0] == '-' || label[len(label)-1] == '-' {
		return errors.New(ValidationLabelHyphen)
	}
	for _, r := range label {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' {
			continue
		}
		return errors.New(ValidationInvalidCharacters)
	}
	return nil
}
