package modules

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// GraphQLModule detecta endpoints GraphQL expostos e testa introspection.
//
// Findings:
//   - GraphQL endpoint ativo → low (informational asset)
//   - Introspection habilitada → high (expõe schema completo)
//   - Introspection parcial (types sem fields) → medium
//   - CORS + credentials=true em endpoint GraphQL → critical
type GraphQLModule struct{}

func (m *GraphQLModule) ID() string           { return "web.graphql" }
func (m *GraphQLModule) Name() string         { return "graphql" }
func (m *GraphQLModule) BinaryName() string   { return "" }
func (m *GraphQLModule) Intensity() Intensity { return IntensitySafeActive }

func (m *GraphQLModule) Preconditions() []ContextKey { return []ContextKey{KeyWebEndpoints} }
func (m *GraphQLModule) Produces() []ContextKey      { return []ContextKey{KeyFindings} }

var graphqlPaths = []string{
	"/graphql", "/api/graphql", "/v1/graphql", "/v2/graphql",
	"/query", "/api/query", "/api/v1/query",
	"/gql", "/api/gql",
	"/consumer/graphql", "/merchant/graphql",
}

const gqlTypenameQuery = `{"query":"{ __typename }"}`
const gqlIntrospectQuery = `{"query":"{ __schema { queryType { name } types { name fields { name } } } }"}`
const gqlPartialQuery = `{"query":"{ __schema { types { name } } }"}`

func (m *GraphQLModule) BuildCommand(_ *ScanContext) (*Command, error) {
	return &Command{Binary: "", Args: []string{}, Timeout: time.Millisecond}, nil
}

func (m *GraphQLModule) ParseLine(_ string) (*Output, error) { return nil, nil }

func (m *GraphQLModule) OnComplete(ctx *ScanContext, _ []Output) []Output {
	if ctx == nil || len(ctx.WebEndpoints) == 0 {
		return nil
	}
	moduleID := m.ID()
	timeout := optionInt(ctx, moduleID, "timeout", 10, 2, 60)
	maxHosts := optionInt(ctx, moduleID, "max_hosts", 10, 1, 200)
	testCORS := optionBool(ctx, moduleID, "test_cors", true)
	requestCtx := scanContext(ctx)

	client := newModuleNoRedirectHTTPClient(time.Duration(timeout) * time.Second)

	roots := hostRoots(ctx.WebEndpoints, maxHosts)
	var findings []Output
	seen := make(map[string]struct{})

	for _, base := range roots {
		for _, path := range graphqlPaths {
			endpoint := strings.TrimSuffix(base, "/") + path
			if _, dup := seen[endpoint]; dup {
				continue
			}

			code, typenameBody := gqlPost(requestCtx, client, endpoint, gqlTypenameQuery)
			if code != 200 {
				continue
			}
			// Valida que a resposta é realmente GraphQL — deve conter "data" ou "__typename"
			// e não ser um soft-404 ou página de erro do servidor.
			if !strings.Contains(typenameBody, `"data"`) && !strings.Contains(typenameBody, `"__typename"`) {
				continue
			}
			if soft, _ := classifyBody(typenameBody, nil); soft {
				continue
			}
			seen[endpoint] = struct{}{}

			// Endpoint ativo (confirmado pela resposta GraphQL válida)
			findings = append(findings, Output{
				Type:       OutputAsset,
				AssetType:  "url",
				Value:      endpoint,
				Properties: map[string]any{"source": "graphql", "type": "graphql_endpoint"},
			})

			host := hostOf(endpoint)

			// Testa introspection completa
			_, introBody := gqlPost(requestCtx, client, endpoint, gqlIntrospectQuery)
			if strings.Contains(introBody, `"__schema"`) {
				typeCount := strings.Count(introBody, `"name"`)
				findings = append(findings, Output{
					Type: OutputFinding,
					Finding: &RawFinding{
						Title: "GraphQL Introspection Enabled",
						Description: fmt.Sprintf(
							"GraphQL introspection is enabled at %s. The schema is fully exposed (~%d type references), "+
								"revealing all queries, mutations, types and fields available to an attacker.",
							endpoint, typeCount,
						),
						Severity:   "high",
						Host:       host,
						Confidence: "confirmed",
						Tags:       []string{"graphql", "introspection", "information-disclosure"},
						Remediation: "Disable introspection in production. In Apollo: " +
							"`introspection: process.env.NODE_ENV !== 'production'`.",
					},
				})
			} else {
				// Testa introspection parcial (bypass comum)
				_, partBody := gqlPost(requestCtx, client, endpoint, gqlPartialQuery)
				if strings.Contains(partBody, `"__schema"`) {
					findings = append(findings, Output{
						Type: OutputFinding,
						Finding: &RawFinding{
							Title:       "GraphQL Partial Introspection Enabled",
							Description: fmt.Sprintf("GraphQL at %s allows partial schema introspection (type listing without fields).", endpoint),
							Severity:    "medium",
							Host:        host,
							Confidence:  "confirmed",
							Tags:        []string{"graphql", "introspection"},
							Remediation: "Fully disable introspection or implement depth/complexity limits.",
						},
					})
				}
			}

			if testCORS {
				corsFindings := checkGraphQLCORS(requestCtx, client, endpoint, host)
				findings = append(findings, corsFindings...)
			}
		}
	}
	return findings
}

func (m *GraphQLModule) RetainOutputHistory() bool { return false }

// gqlPost envia query GraphQL via POST JSON e retorna status + corpo.
func gqlPost(ctx context.Context, client *http.Client, endpoint, query string) (int, string) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewBufferString(query))
	if err != nil {
		return 0, ""
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return 0, ""
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 128*1024))
	return resp.StatusCode, string(b)
}

// checkGraphQLCORS verifica se o endpoint GraphQL aceita origem arbitrária com credentials.
func checkGraphQLCORS(ctx context.Context, client *http.Client, endpoint, host string) []Output {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Origin", "https://evil-attacker.com")
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BlackhornScanner/1.0)")
	resp, err := client.Do(req)
	if err != nil {
		return nil
	}
	resp.Body.Close()

	allowOrigin := resp.Header.Get("Access-Control-Allow-Origin")
	allowCreds := strings.ToLower(resp.Header.Get("Access-Control-Allow-Credentials"))
	if !strings.Contains(allowOrigin, "evil-attacker.com") || allowCreds != "true" {
		return nil
	}

	return []Output{{
		Type: OutputFinding,
		Finding: &RawFinding{
			Title: "GraphQL + CORS Credentials Leak",
			Description: fmt.Sprintf(
				"GraphQL endpoint %s reflects arbitrary Origin with credentials=true. "+
					"An attacker can make authenticated GraphQL queries from any domain.",
				endpoint,
			),
			Severity:    "critical",
			Host:        host,
			Confidence:  "confirmed",
			Tags:        []string{"graphql", "cors", "credentials", "critical"},
			Remediation: "Fix CORS policy: never reflect arbitrary origins for credentialed requests.",
		},
	}}
}

// gqlUnmarshalTypes extrai nomes de tipos do schema introspection (para logging).
func gqlUnmarshalTypes(body string) []string {
	var result struct {
		Data struct {
			Schema struct {
				Types []struct {
					Name string `json:"name"`
				} `json:"types"`
			} `json:"__schema"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil {
		return nil
	}
	names := make([]string, 0, len(result.Data.Schema.Types))
	for _, t := range result.Data.Schema.Types {
		if !strings.HasPrefix(t.Name, "__") {
			names = append(names, t.Name)
		}
	}
	return names
}
