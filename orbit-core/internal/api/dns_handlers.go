package api

import (
	"net/http"

	dnsanalyzer "github.com/orbit-security/orbit-core/internal/dns"
)

func (s *Server) handleDNSResolvers(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"resolvers": dnsanalyzer.PublicResolvers(),
	})
}

func (s *Server) handleDNSScanUDP(w http.ResponseWriter, r *http.Request) {
	var body dnsanalyzer.Request
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	response, err := dnsanalyzer.ScanUDP(r.Context(), body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleDNSBenchmark(w http.ResponseWriter, r *http.Request) {
	var body dnsanalyzer.Request
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	response, err := dnsanalyzer.BenchmarkResolvers(r.Context(), body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleDNSCompareUDPDoT(w http.ResponseWriter, r *http.Request) {
	var body dnsanalyzer.Request
	if err := decodeJSONBody(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	response, err := dnsanalyzer.CompareUDPDoT(r.Context(), body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, response)
}
