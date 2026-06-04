package dns

type Resolver struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Address     string `json:"address"`
	SupportsUDP bool   `json:"supportsUdp"`
	SupportsDOT bool   `json:"supportsDot"`
	DOTHostname string `json:"dotHostname,omitempty"`
}

type Request struct {
	Domain     string `json:"domain"`
	RecordType string `json:"recordType"`
	TimeoutMs  int    `json:"timeoutMs"`
	Queries    int    `json:"queries"`
}

type Flags struct {
	RA bool `json:"ra"`
	AA bool `json:"aa"`
}

type QueryResult struct {
	ResolverID      string   `json:"resolverId"`
	ResolverName    string   `json:"resolverName"`
	ResolverAddress string   `json:"resolverAddress"`
	Protocol        string   `json:"protocol"`
	Domain          string   `json:"domain"`
	RCode           string   `json:"rcode"`
	LatencyMs       float64  `json:"latencyMs"`
	RecordsA        []string `json:"recordsA"`
	RecordsAAAA     []string `json:"recordsAAAA,omitempty"`
	CNAME           []string `json:"cname,omitempty"`
	Flags           Flags    `json:"flags"`
	ErrorType       string   `json:"errorType,omitempty"`
	ErrorMessage    string   `json:"errorMessage,omitempty"`
	Alerts          []string `json:"alerts"`
	AlertCodes      []string `json:"alertCodes,omitempty"`
}

type Summary struct {
	Total            int     `json:"total"`
	Success          int     `json:"success"`
	Timeout          int     `json:"timeout"`
	NoResponse       int     `json:"noResponse"`
	Divergent        int     `json:"divergent"`
	Errors           int     `json:"errors"`
	FastestResolver  string  `json:"fastestResolver,omitempty"`
	SlowestResolver  string  `json:"slowestResolver,omitempty"`
	AverageLatencyMs float64 `json:"averageLatencyMs,omitempty"`
	MedianLatencyMs  float64 `json:"medianLatencyMs,omitempty"`
}

type ScanResponse struct {
	Domain          string        `json:"domain"`
	Mode            string        `json:"mode"`
	RecordType      string        `json:"recordType"`
	Perspective     string        `json:"perspective"`
	PerspectiveCode string        `json:"perspectiveCode"`
	Summary         Summary       `json:"summary"`
	Results         []QueryResult `json:"results"`
}

type BenchmarkResult struct {
	ResolverID       string    `json:"resolverId"`
	ResolverName     string    `json:"resolverName"`
	ResolverAddress  string    `json:"resolverAddress"`
	Domain           string    `json:"domain"`
	Queries          int       `json:"queries"`
	SamplesMs        []float64 `json:"samplesMs"`
	AverageLatencyMs float64   `json:"averageLatencyMs"`
	MedianLatencyMs  float64   `json:"medianLatencyMs"`
	MinLatencyMs     float64   `json:"minLatencyMs"`
	MaxLatencyMs     float64   `json:"maxLatencyMs"`
	TimeoutCount     int       `json:"timeoutCount"`
	ErrorCount       int       `json:"errorCount"`
	RCode            string    `json:"rcode,omitempty"`
	RecordsA         []string  `json:"recordsA"`
	Alerts           []string  `json:"alerts"`
	AlertCodes       []string  `json:"alertCodes,omitempty"`
}

type BenchmarkResponse struct {
	Domain          string            `json:"domain"`
	Mode            string            `json:"mode"`
	RecordType      string            `json:"recordType"`
	Queries         int               `json:"queries"`
	Perspective     string            `json:"perspective"`
	PerspectiveCode string            `json:"perspectiveCode"`
	Summary         Summary           `json:"summary"`
	Results         []BenchmarkResult `json:"results"`
}

type ProtocolComparison struct {
	ResolverID      string   `json:"resolverId"`
	ResolverName    string   `json:"resolverName"`
	ResolverAddress string   `json:"resolverAddress"`
	DOTHostname     string   `json:"dotHostname,omitempty"`
	Domain          string   `json:"domain"`
	UDPLatencyMs    *float64 `json:"udpLatencyMs,omitempty"`
	DOTLatencyMs    *float64 `json:"dotLatencyMs,omitempty"`
	DifferenceMs    *float64 `json:"differenceMs,omitempty"`
	OverheadPercent *float64 `json:"overheadPercent,omitempty"`
	UDPRCode        string   `json:"udpRcode,omitempty"`
	DOTRCode        string   `json:"dotRcode,omitempty"`
	TLSStatus       string   `json:"tlsStatus"`
	ErrorType       string   `json:"errorType,omitempty"`
	ErrorMessage    string   `json:"errorMessage,omitempty"`
	Alerts          []string `json:"alerts"`
	AlertCodes      []string `json:"alertCodes,omitempty"`
}

type CompareResponse struct {
	Domain            string               `json:"domain"`
	Mode              string               `json:"mode"`
	RecordType        string               `json:"recordType"`
	Queries           int                  `json:"queries"`
	Perspective       string               `json:"perspective"`
	PerspectiveCode   string               `json:"perspectiveCode"`
	TechnicalNote     string               `json:"technicalNote"`
	TechnicalNoteCode string               `json:"technicalNoteCode"`
	Summary           Summary              `json:"summary"`
	Results           []ProtocolComparison `json:"results"`
}

const (
	ModeUDPScan     = "udp_scan"
	ModePerformance = "performance"
	ModeUDPDoT      = "udp_dot"
	ProtocolUDP     = "UDP"
	ProtocolDOT     = "DoT"
)

const (
	PerspectiveLocalExecution = "local_execution"
	TechnicalNoteDoTHandshake = "dot_handshake"
)

const (
	AlertQueryBuildError        = "query_build_error"
	AlertNoResponse             = "no_response"
	AlertParseError             = "parse_error"
	AlertTimeout                = "timeout"
	AlertTLSError               = "tls_error"
	AlertDOTUnsupported         = "dot_unsupported"
	AlertDOTUnsupportedResolver = "dot_unsupported_resolver"
	AlertNetworkError           = "network_error"
	AlertEmptyResponse          = "empty_response"
	AlertRecurringTimeout       = "recurring_timeout"
	AlertRCODEUDPDoTDivergence  = "rcode_udp_dot_divergence"
	AlertRecordDivergence       = "record_divergence"
	AlertRCODENXDOMAIN          = "rcode_nxdomain"
	AlertRCODESERVFAIL          = "rcode_servfail"
	AlertRCODEREFUSED           = "rcode_refused"
	AlertRCodeOther             = "rcode_other"
)

const PerspectiveNote = PerspectiveLocalExecution
const DOTTechnicalNote = TechnicalNoteDoTHandshake
