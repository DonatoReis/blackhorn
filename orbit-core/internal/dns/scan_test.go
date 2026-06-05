package dns

import (
	"context"
	"fmt"
	"sync/atomic"
	"testing"
	"time"
)

func TestRunResolverFanoutLimitsConcurrency(t *testing.T) {
	resolvers := testResolvers(maxConcurrentResolverQueries*3 + 1)
	var active int64
	var maxActive int64

	results := runResolverFanout(context.Background(), resolvers,
		func(resolver Resolver) string {
			return "canceled:" + resolver.ID
		},
		func(_ context.Context, resolver Resolver) string {
			current := atomic.AddInt64(&active, 1)
			updateMaxInt64(&maxActive, current)
			time.Sleep(2 * time.Millisecond)
			atomic.AddInt64(&active, -1)
			return "queried:" + resolver.ID
		},
	)

	if got := len(results); got != len(resolvers) {
		t.Fatalf("results len = %d, want %d", got, len(resolvers))
	}
	if got := atomic.LoadInt64(&maxActive); got > int64(maxConcurrentResolverQueries) {
		t.Fatalf("max active resolver queries = %d, want <= %d", got, maxConcurrentResolverQueries)
	}
	for idx, result := range results {
		want := "queried:" + resolvers[idx].ID
		if result != want {
			t.Fatalf("results[%d] = %q, want %q", idx, result, want)
		}
	}
}

func TestRunResolverFanoutStopsSchedulingAfterContextCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	resolvers := testResolvers(maxConcurrentResolverQueries + 5)
	var launched int64

	results := runResolverFanout(ctx, resolvers,
		func(resolver Resolver) string {
			return "canceled:" + resolver.ID
		},
		func(ctx context.Context, resolver Resolver) string {
			current := atomic.AddInt64(&launched, 1)
			if current == int64(maxConcurrentResolverQueries) {
				cancel()
			}
			<-ctx.Done()
			return "queried:" + resolver.ID
		},
	)

	if got := atomic.LoadInt64(&launched); got > int64(maxConcurrentResolverQueries) {
		t.Fatalf("launched resolver queries = %d, want <= %d", got, maxConcurrentResolverQueries)
	}

	canceled := 0
	for _, result := range results {
		if len(result) >= len("canceled:") && result[:len("canceled:")] == "canceled:" {
			canceled++
		}
	}
	if canceled == 0 {
		t.Fatalf("canceled results = 0, want at least one resolver canceled before launch")
	}
	if canceled+int(atomic.LoadInt64(&launched)) != len(resolvers) {
		t.Fatalf("canceled + launched = %d, want %d", canceled+int(atomic.LoadInt64(&launched)), len(resolvers))
	}
}

func testResolvers(count int) []Resolver {
	resolvers := make([]Resolver, count)
	for idx := range resolvers {
		resolvers[idx] = Resolver{
			ID:          fmt.Sprintf("resolver-%02d", idx),
			Name:        fmt.Sprintf("Resolver %02d", idx),
			Address:     fmt.Sprintf("192.0.2.%d", idx+1),
			SupportsUDP: true,
		}
	}
	return resolvers
}

func updateMaxInt64(target *int64, value int64) {
	for {
		current := atomic.LoadInt64(target)
		if value <= current || atomic.CompareAndSwapInt64(target, current, value) {
			return
		}
	}
}
