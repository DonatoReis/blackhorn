package db

import (
	"database/sql"
	"fmt"
	"path/filepath"

	_ "github.com/mattn/go-sqlite3"
)

type DB struct {
	*sql.DB
}

func Open(dataDir string) (*DB, error) {
	dbPath := filepath.Join(dataDir, "orbit.db")
	// cache_size=-32000 → 32MB page cache; temp_store=MEMORY evita I/O em temp tables;
	// mmap_size=256MB deixa o kernel mapear leituras; busy_timeout=10s para writes concorrentes
	dsn := fmt.Sprintf(
		"file:%s?_journal_mode=WAL&_foreign_keys=ON&_synchronous=NORMAL"+
			"&_busy_timeout=10000&_cache_size=-32000&_temp_store=MEMORY"+
			"&_mmap_size=268435456",
		dbPath,
	)

	sqlDB, err := sql.Open("sqlite3", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}

	// WAL permite leitores concorrentes; apenas 1 writer ativo no SQLite
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)
	sqlDB.SetConnMaxLifetime(0) // conexão permanente — evita reconnect overhead

	db := &DB{sqlDB}
	if err := db.migrate(); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}

	// PRAGMA optimize analisa estatísticas de uso acumulado — melhora query planner
	if _, err := db.Exec(`PRAGMA optimize`); err != nil {
		return nil, fmt.Errorf("pragma optimize: %w", err)
	}

	return db, nil
}
