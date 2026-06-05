package db

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func TestUpdateJobStatusPersistsDuration(t *testing.T) {
	ctx := context.Background()
	db, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	project, err := db.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := db.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := db.CreateScan(ctx, target.ID, "standard", "{}")
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}
	job, err := db.CreateScanJob(ctx, scan.ID, "recon.dig", "dig")
	if err != nil {
		t.Fatalf("create job: %v", err)
	}
	if err := db.SetJobStarted(ctx, job.ID); err != nil {
		t.Fatalf("start job: %v", err)
	}

	exitCode := 0
	if err := db.UpdateJobStatus(ctx, job.ID, "completed", &exitCode, nil, false, 8, 1234); err != nil {
		t.Fatalf("update job: %v", err)
	}

	jobs, err := db.GetScanJobs(ctx, scan.ID)
	if err != nil {
		t.Fatalf("get jobs: %v", err)
	}
	if len(jobs) != 1 {
		t.Fatalf("got %d jobs, want 1", len(jobs))
	}
	if jobs[0].DurationMs == nil {
		t.Fatal("duration_ms was not persisted")
	}
	if *jobs[0].DurationMs != 1234 {
		t.Fatalf("duration_ms = %d, want 1234", *jobs[0].DurationMs)
	}
}

func TestGetScanJobsPagePaginates(t *testing.T) {
	ctx := context.Background()
	db, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	project, err := db.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := db.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := db.CreateScan(ctx, target.ID, "standard", "{}")
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	base := time.Date(2026, 6, 5, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 4; i++ {
		job, err := db.CreateScanJob(ctx, scan.ID, fmt.Sprintf("module.%d", i), fmt.Sprintf("Module %d", i))
		if err != nil {
			t.Fatalf("create job %d: %v", i, err)
		}
		if _, err := db.ExecContext(ctx,
			`UPDATE scan_jobs SET started_at = ? WHERE id = ?`,
			base.Add(time.Duration(i)*time.Minute).Format(time.RFC3339),
			job.ID,
		); err != nil {
			t.Fatalf("set job started_at %d: %v", i, err)
		}
	}

	jobs, err := db.GetScanJobsPage(ctx, scan.ID, 2, 1)
	if err != nil {
		t.Fatalf("GetScanJobsPage: %v", err)
	}
	if len(jobs) != 2 {
		t.Fatalf("jobs length = %d, want 2", len(jobs))
	}
	if jobs[0].ModuleID != "module.1" || jobs[1].ModuleID != "module.2" {
		t.Fatalf("jobs page = [%s %s], want [module.1 module.2]", jobs[0].ModuleID, jobs[1].ModuleID)
	}
}

func TestSetDisabledModulesNormalizesInput(t *testing.T) {
	ctx := context.Background()
	db, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	project, err := db.CreateProject(ctx, "test", nil, nil)
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	target, err := db.CreateTarget(ctx, project.ID, "example.com", "domain", "example.com", nil)
	if err != nil {
		t.Fatalf("create target: %v", err)
	}
	scan, err := db.CreateScan(ctx, target.ID, "standard", "{}")
	if err != nil {
		t.Fatalf("create scan: %v", err)
	}

	if err := db.SetDisabledModules(ctx, scan.ID, []string{" web.httpx ", "", "web.httpx", "recon.dig"}); err != nil {
		t.Fatalf("SetDisabledModules: %v", err)
	}
	got, err := db.GetDisabledModules(ctx, scan.ID)
	if err != nil {
		t.Fatalf("GetDisabledModules: %v", err)
	}
	if len(got) != 2 || !got["web.httpx"] || !got["recon.dig"] {
		t.Fatalf("disabled modules = %v, want web.httpx and recon.dig only", got)
	}
}
