package dns

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"time"
)

func queryOnce(ctx context.Context, resolver Resolver, protocol, domain, recordType string, timeout time.Duration) QueryResult {
	start := time.Now()
	result := QueryResult{
		ResolverID:      resolver.ID,
		ResolverName:    resolver.Name,
		ResolverAddress: resolver.Address,
		Protocol:        protocol,
		Domain:          domain,
		RecordsA:        []string{},
		RecordsAAAA:     []string{},
		CNAME:           []string{},
		Alerts:          []string{},
		AlertCodes:      []string{},
	}
	payload, id, err := buildQuery(domain, recordType)
	if err != nil {
		result.ErrorType = "parse_error"
		result.ErrorMessage = err.Error()
		addQueryAlert(&result, AlertQueryBuildError)
		return result
	}

	var response []byte
	switch protocol {
	case ProtocolDOT:
		response, err = exchangeDOT(ctx, resolver, payload, timeout)
	default:
		response, err = exchangeUDP(ctx, resolver, payload, timeout)
	}
	result.LatencyMs = elapsedMs(start)
	if err != nil {
		applyQueryError(&result, err, protocol)
		return result
	}
	if len(response) == 0 {
		result.ErrorType = "no_response"
		result.ErrorMessage = "resolver returned an empty response"
		addQueryAlert(&result, AlertNoResponse)
		return result
	}

	parsed, err := parseResponse(response, id)
	if err != nil {
		result.ErrorType = "parse_error"
		result.ErrorMessage = err.Error()
		addQueryAlert(&result, AlertParseError)
		return result
	}
	result.RCode = parsed.RCode
	result.RecordsA = parsed.RecordsA
	result.RecordsAAAA = parsed.RecordsAAAA
	result.CNAME = parsed.CNAME
	result.Flags = Flags{RA: parsed.RecursionAvailable, AA: parsed.Authoritative}
	addQueryAlert(&result, alertCodesForResult(result, recordType)...)
	return result
}

func exchangeUDP(ctx context.Context, resolver Resolver, payload []byte, timeout time.Duration) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	conn, err := (&net.Dialer{Timeout: timeout}).DialContext(ctx, "udp", net.JoinHostPort(resolver.Address, "53"))
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	deadline := time.Now().Add(timeout)
	if ctxDeadline, ok := ctx.Deadline(); ok && ctxDeadline.Before(deadline) {
		deadline = ctxDeadline
	}
	if err := conn.SetDeadline(deadline); err != nil {
		return nil, err
	}
	if _, err := conn.Write(payload); err != nil {
		return nil, err
	}
	buf := make([]byte, 4096)
	n, err := conn.Read(buf)
	if err != nil {
		return nil, err
	}
	return buf[:n], nil
}

func exchangeDOT(ctx context.Context, resolver Resolver, payload []byte, timeout time.Duration) ([]byte, error) {
	if !resolver.SupportsDOT || resolver.DOTHostname == "" {
		return nil, errors.New("resolver does not support DoT")
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	dialer := &net.Dialer{Timeout: timeout}
	conn, err := tls.DialWithDialer(dialer, "tcp", net.JoinHostPort(resolver.Address, "853"), &tls.Config{
		ServerName: resolver.DOTHostname,
		MinVersion: tls.VersionTLS12,
	})
	if err != nil {
		return nil, fmt.Errorf("tls handshake: %w", err)
	}
	defer conn.Close()
	deadline := time.Now().Add(timeout)
	if ctxDeadline, ok := ctx.Deadline(); ok && ctxDeadline.Before(deadline) {
		deadline = ctxDeadline
	}
	if err := conn.SetDeadline(deadline); err != nil {
		return nil, err
	}

	frame := make([]byte, 2, len(payload)+2)
	binary.BigEndian.PutUint16(frame, uint16(len(payload)))
	frame = append(frame, payload...)
	if _, err := conn.Write(frame); err != nil {
		return nil, err
	}
	var prefix [2]byte
	if _, err := io.ReadFull(conn, prefix[:]); err != nil {
		return nil, err
	}
	length := int(binary.BigEndian.Uint16(prefix[:]))
	if length == 0 {
		return nil, nil
	}
	if length > 4096 {
		return nil, errors.New("DoT response too large")
	}
	response := make([]byte, length)
	if _, err := io.ReadFull(conn, response); err != nil {
		return nil, err
	}
	return response, nil
}

func applyQueryError(result *QueryResult, err error, protocol string) {
	result.ErrorMessage = err.Error()
	if isTimeout(err) {
		result.ErrorType = "timeout"
		addQueryAlert(result, AlertTimeout)
		return
	}
	if protocol == ProtocolDOT && (strings.Contains(strings.ToLower(err.Error()), "tls") || strings.Contains(strings.ToLower(err.Error()), "handshake")) {
		result.ErrorType = "tls_error"
		addQueryAlert(result, AlertTLSError)
		return
	}
	if strings.Contains(err.Error(), "does not support DoT") {
		result.ErrorType = "unsupported"
		addQueryAlert(result, AlertDOTUnsupportedResolver)
		return
	}
	result.ErrorType = "network_error"
	addQueryAlert(result, AlertNetworkError)
}

func alertCodesForResult(result QueryResult, recordType string) []string {
	alerts := make([]string, 0, 2)
	switch result.RCode {
	case "", "NOERROR":
	case "NXDOMAIN":
		alerts = append(alerts, AlertRCODENXDOMAIN)
	case "SERVFAIL":
		alerts = append(alerts, AlertRCODESERVFAIL)
	case "REFUSED":
		alerts = append(alerts, AlertRCODEREFUSED)
	default:
		alerts = append(alerts, AlertRCodeOther)
	}
	if result.ErrorType == "" && result.RCode == "NOERROR" {
		if strings.EqualFold(recordType, "AAAA") && len(result.RecordsAAAA) == 0 {
			alerts = append(alerts, AlertEmptyResponse)
		}
		if !strings.EqualFold(recordType, "AAAA") && len(result.RecordsA) == 0 {
			alerts = append(alerts, AlertEmptyResponse)
		}
	}
	return alerts
}

func addQueryAlert(result *QueryResult, codes ...string) {
	result.AlertCodes = appendUnique(result.AlertCodes, codes...)
	result.Alerts = appendUnique(result.Alerts, codes...)
}

func isTimeout(err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	netErr, ok := errors.AsType[net.Error](err)
	return ok && netErr.Timeout()
}

func elapsedMs(start time.Time) float64 {
	return float64(time.Since(start).Microseconds()) / 1000
}
