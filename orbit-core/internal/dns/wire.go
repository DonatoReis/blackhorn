package dns

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"
)

const (
	dnsTypeA     uint16 = 1
	dnsTypeCNAME uint16 = 5
	dnsTypeAAAA  uint16 = 28
	dnsClassIN   uint16 = 1
)

type parsedMessage struct {
	ID                 uint16
	RCode              string
	Authoritative      bool
	RecursionAvailable bool
	RecordsA           []string
	RecordsAAAA        []string
	CNAME              []string
}

func buildQuery(domain string, recordType string) ([]byte, uint16, error) {
	id := randomID()
	qtype := dnsTypeA
	if strings.EqualFold(recordType, "AAAA") {
		qtype = dnsTypeAAAA
	}

	msg := make([]byte, 12, 512)
	binary.BigEndian.PutUint16(msg[0:2], id)
	binary.BigEndian.PutUint16(msg[2:4], 0x0100) // RD
	binary.BigEndian.PutUint16(msg[4:6], 1)

	for _, label := range strings.Split(domain, ".") {
		if len(label) > 63 {
			return nil, 0, errors.New("domain label exceeds 63 bytes")
		}
		msg = append(msg, byte(len(label)))
		msg = append(msg, label...)
	}
	msg = append(msg, 0)
	msg = binary.BigEndian.AppendUint16(msg, qtype)
	msg = binary.BigEndian.AppendUint16(msg, dnsClassIN)
	return msg, id, nil
}

func parseResponse(msg []byte, expectedID uint16) (parsedMessage, error) {
	if len(msg) < 12 {
		return parsedMessage{}, errors.New("DNS response too short")
	}

	parsed := parsedMessage{
		ID:                 binary.BigEndian.Uint16(msg[0:2]),
		RCode:              rcodeName(int(msg[3] & 0x0f)),
		Authoritative:      msg[2]&0x04 != 0,
		RecursionAvailable: msg[3]&0x80 != 0,
	}
	if parsed.ID != expectedID {
		return parsedMessage{}, errors.New("DNS response id mismatch")
	}

	qdCount := int(binary.BigEndian.Uint16(msg[4:6]))
	anCount := int(binary.BigEndian.Uint16(msg[6:8]))
	offset := 12
	var err error
	for i := 0; i < qdCount; i++ {
		_, offset, err = readName(msg, offset, 0)
		if err != nil {
			return parsedMessage{}, err
		}
		if offset+4 > len(msg) {
			return parsedMessage{}, errors.New("DNS question truncated")
		}
		offset += 4
	}

	for i := 0; i < anCount; i++ {
		_, offset, err = readName(msg, offset, 0)
		if err != nil {
			return parsedMessage{}, err
		}
		if offset+10 > len(msg) {
			return parsedMessage{}, errors.New("DNS answer truncated")
		}
		typ := binary.BigEndian.Uint16(msg[offset : offset+2])
		class := binary.BigEndian.Uint16(msg[offset+2 : offset+4])
		rdLength := int(binary.BigEndian.Uint16(msg[offset+8 : offset+10]))
		offset += 10
		if offset+rdLength > len(msg) {
			return parsedMessage{}, errors.New("DNS rdata truncated")
		}

		if class == dnsClassIN {
			switch typ {
			case dnsTypeA:
				if rdLength == net.IPv4len {
					parsed.RecordsA = append(parsed.RecordsA, net.IP(msg[offset:offset+rdLength]).String())
				}
			case dnsTypeAAAA:
				if rdLength == net.IPv6len {
					parsed.RecordsAAAA = append(parsed.RecordsAAAA, net.IP(msg[offset:offset+rdLength]).String())
				}
			case dnsTypeCNAME:
				name, _, err := readName(msg, offset, 0)
				if err == nil && name != "" {
					parsed.CNAME = append(parsed.CNAME, name)
				}
			}
		}
		offset += rdLength
	}

	return parsed, nil
}

func readName(msg []byte, offset int, depth int) (string, int, error) {
	if depth > 16 {
		return "", offset, errors.New("DNS compression pointer loop")
	}
	labels := make([]string, 0, 4)
	cursor := offset
	next := offset
	jumped := false

	for {
		if cursor >= len(msg) {
			return "", offset, errors.New("DNS name truncated")
		}
		length := int(msg[cursor])
		if length&0xc0 == 0xc0 {
			if cursor+1 >= len(msg) {
				return "", offset, errors.New("DNS compression pointer truncated")
			}
			pointer := int(binary.BigEndian.Uint16(msg[cursor:cursor+2]) & 0x3fff)
			if !jumped {
				next = cursor + 2
				jumped = true
			}
			name, _, err := readName(msg, pointer, depth+1)
			if err != nil {
				return "", offset, err
			}
			if name != "" {
				labels = append(labels, strings.Split(name, ".")...)
			}
			break
		}
		if length&0xc0 != 0 {
			return "", offset, errors.New("unsupported DNS label encoding")
		}
		cursor++
		if length == 0 {
			if !jumped {
				next = cursor
			}
			break
		}
		if cursor+length > len(msg) {
			return "", offset, errors.New("DNS label truncated")
		}
		labels = append(labels, string(msg[cursor:cursor+length]))
		cursor += length
	}
	return strings.Join(labels, "."), next, nil
}

func rcodeName(code int) string {
	switch code {
	case 0:
		return "NOERROR"
	case 1:
		return "FORMERR"
	case 2:
		return "SERVFAIL"
	case 3:
		return "NXDOMAIN"
	case 4:
		return "NOTIMP"
	case 5:
		return "REFUSED"
	default:
		return fmt.Sprintf("RCODE_%d", code)
	}
}

func randomID() uint16 {
	var buf [2]byte
	if _, err := rand.Read(buf[:]); err == nil {
		return binary.BigEndian.Uint16(buf[:])
	}
	return uint16(time.Now().UnixNano())
}
