package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/orbit-security/orbit-core/internal/api"
	"github.com/orbit-security/orbit-core/internal/db"
	"github.com/orbit-security/orbit-core/internal/tools"
)

var version = "0.0.0-dev"

func main() {
	port := flag.Int("port", 52834, "HTTP port to listen on")
	dataDir := flag.String("data-dir", defaultDataDir(), "Data directory")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelDebug,
	}))
	slog.SetDefault(logger)

	slog.Info("Starting orbit-core", "version", version, "port", *port, "data_dir", *dataDir)

	if err := os.MkdirAll(*dataDir, 0750); err != nil {
		slog.Error("Failed to create data dir", "error", err)
		os.Exit(1)
	}

	// Inicializa banco SQLite
	database, err := db.Open(*dataDir)
	if err != nil {
		slog.Error("Failed to open database", "error", err)
		os.Exit(1)
	}
	defer database.Close()

	if scans, jobs, err := database.RecoverInterruptedScans(context.Background()); err != nil {
		slog.Warn("Failed to recover interrupted scans", "error", err)
	} else if scans > 0 || jobs > 0 {
		slog.Warn("Recovered interrupted scans", "scans", scans, "jobs", jobs)
	}

	// Inicializa tool manager
	toolManager := tools.NewManager(*dataDir)

	// Monta o servidor HTTP
	srv := api.NewServer(api.Config{
		Version:     version,
		DB:          database,
		ToolManager: toolManager,
		DataDir:     *dataDir,
	})

	httpServer := newHTTPServer(fmt.Sprintf("127.0.0.1:%d", *port), srv.Router())

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		slog.Info("orbit-core listening", "addr", httpServer.Addr)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("HTTP server error", "error", err)
			stop()
		}
	}()

	<-ctx.Done()
	slog.Info("Shutting down orbit-core…")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		slog.Error("Shutdown error", "error", err)
	}

	slog.Info("orbit-core stopped")
}

func defaultDataDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "/tmp/.blackhorn"
	}
	return defaultDataDirForHome(home)
}

func defaultDataDirForHome(home string) string {
	preferred := filepath.Join(home, ".blackhorn")
	legacy := filepath.Join(home, ".orbit")
	if _, err := os.Stat(preferred); err == nil {
		return preferred
	}
	if _, err := os.Stat(legacy); err == nil {
		return legacy
	}
	return preferred
}

func newHTTPServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
}
