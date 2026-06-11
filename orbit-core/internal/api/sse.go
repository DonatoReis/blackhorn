package api

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"sync"

	"github.com/orbit-security/orbit-core/internal/privacy"
)

// SSEEmitter gerencia conexões SSE e publica eventos.
type SSEEmitter struct {
	mu      sync.RWMutex
	clients map[chan sseEvent]struct{}
}

type sseEvent struct {
	Event   string
	Payload []byte
}

func NewSSEEmitter() *SSEEmitter {
	return &SSEEmitter{
		clients: make(map[chan sseEvent]struct{}),
	}
}

// Emit publica um evento para todos os clientes SSE conectados.
// O lock é mantido apenas para copiar os channels — a entrega ocorre sem lock,
// eliminando contention quando há múltiplos clientes ou eventos de alta frequência.
func (e *SSEEmitter) Emit(event string, payload any) {
	b, err := json.Marshal(privacy.SanitizeEventValue(payload))
	if err != nil {
		slog.Error("emit marshal", "error", err)
		return
	}
	ev := sseEvent{Event: event, Payload: b}

	e.mu.RLock()
	clients := make([]chan sseEvent, 0, len(e.clients))
	for ch := range e.clients {
		clients = append(clients, ch)
	}
	e.mu.RUnlock()

	for _, ch := range clients {
		select {
		case ch <- ev:
		default:
			// cliente lento — descarta evento
		}
	}
}

// handleSSE é o endpoint SSE que o Tauri escuta via EventSource.
func (s *Server) handleSSE(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "SSE not supported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	ch := make(chan sseEvent, 64)
	s.emitter.mu.Lock()
	s.emitter.clients[ch] = struct{}{}
	s.emitter.mu.Unlock()

	defer func() {
		s.emitter.mu.Lock()
		delete(s.emitter.clients, ch)
		s.emitter.mu.Unlock()
		close(ch)
	}()

	// Envia heartbeat inicial
	fmt.Fprintf(w, ": heartbeat\n\n")
	flusher.Flush()

	for {
		select {
		case <-r.Context().Done():
			return
		case ev, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Event, ev.Payload)
			flusher.Flush()
		}
	}
}
