package dns

import (
	"encoding/binary"
	"testing"
)

func TestParseResponseARecord(t *testing.T) {
	query, id, err := buildQuery("example.com", "A")
	if err != nil {
		t.Fatalf("buildQuery() error = %v", err)
	}
	response := append([]byte{}, query...)
	response[2] = 0x81
	response[3] = 0x80
	binary.BigEndian.PutUint16(response[6:8], 1)
	response = append(response,
		0xc0, 0x0c, // compressed name pointer to question
		0x00, 0x01, // A
		0x00, 0x01, // IN
		0x00, 0x00, 0x00, 0x3c, // TTL
		0x00, 0x04, // length
		93, 184, 216, 34,
	)

	parsed, err := parseResponse(response, id)
	if err != nil {
		t.Fatalf("parseResponse() error = %v", err)
	}
	if parsed.RCode != "NOERROR" {
		t.Fatalf("RCode = %q, want NOERROR", parsed.RCode)
	}
	if !parsed.RecursionAvailable {
		t.Fatalf("RecursionAvailable = false, want true")
	}
	if len(parsed.RecordsA) != 1 || parsed.RecordsA[0] != "93.184.216.34" {
		t.Fatalf("RecordsA = %#v", parsed.RecordsA)
	}
}
