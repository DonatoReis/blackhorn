package planner

import (
	"fmt"
	"sort"
	"strings"

	"github.com/orbit-security/orbit-core/internal/modules"
)

type BlockedModule struct {
	ModuleID       string   `json:"module_id"`
	Reason         string   `json:"reason"`
	DisabledReason string   `json:"disabled_reason"`
	BlockedBy      []string `json:"blocked_by"`
	MissingContext []string `json:"missing_context"`
}

type ModulePolicyPreview struct {
	DisabledModules  []string        `json:"disabled_modules"`
	BlockedModules   []BlockedModule `json:"blocked_modules"`
	EffectiveModules []string        `json:"effective_modules"`
}

func (p ModulePolicyPreview) IsUserDisabled(moduleID string) bool {
	return contains(p.DisabledModules, moduleID)
}

func (p ModulePolicyPreview) BlockFor(moduleID string) (BlockedModule, bool) {
	for _, block := range p.BlockedModules {
		if block.ModuleID == moduleID {
			return block, true
		}
	}
	return BlockedModule{}, false
}

func ResolveModulePolicy(plan *Plan, reg *modules.Registry, disabledModules []string) ModulePolicyPreview {
	if plan == nil || reg == nil {
		return ModulePolicyPreview{}
	}

	moduleOrder := orderedModuleIDs(plan)
	moduleSet := make(map[string]bool, len(moduleOrder))
	for _, id := range moduleOrder {
		moduleSet[id] = true
	}

	disabled := normalizeDisabledModules(disabledModules, moduleSet)
	disabledSet := make(map[string]bool, len(disabled))
	for _, id := range disabled {
		disabledSet[id] = true
	}

	available := initialContext(plan.TargetType, plan.TargetValue)
	status := make(map[string]string, len(moduleOrder))
	effective := make([]string, 0, len(moduleOrder))
	blocks := make([]BlockedModule, 0)

	for _, stage := range plan.Stages {
		stageProduces := make([]modules.ContextKey, 0)
		for _, moduleID := range stage {
			mod, ok := reg.Get(moduleID)
			if !ok {
				continue
			}
			if disabledSet[moduleID] {
				status[moduleID] = "user"
				continue
			}
			missing := missingContext(mod, available, plan.TargetType)
			if len(missing) > 0 {
				status[moduleID] = "dependency"
				blocks = append(blocks, BlockedModule{
					ModuleID:       moduleID,
					Reason:         dependencyReason(missing),
					DisabledReason: "dependency",
					BlockedBy:      blockedByForMissing(moduleOrder, reg, status, disabledSet, missing),
					MissingContext: contextLabels(missing),
				})
				continue
			}
			status[moduleID] = "effective"
			effective = append(effective, moduleID)
			stageProduces = append(stageProduces, mod.Produces()...)
		}
		for _, key := range stageProduces {
			available[key] = true
		}
	}

	return ModulePolicyPreview{
		DisabledModules:  disabled,
		BlockedModules:   blocks,
		EffectiveModules: effective,
	}
}

func orderedModuleIDs(plan *Plan) []string {
	seen := make(map[string]bool)
	ids := make([]string, 0, len(plan.Modules))
	for _, stage := range plan.Stages {
		for _, id := range stage {
			if !seen[id] {
				ids = append(ids, id)
				seen[id] = true
			}
		}
	}
	for _, mod := range plan.Modules {
		if !seen[mod.ModuleID] {
			ids = append(ids, mod.ModuleID)
			seen[mod.ModuleID] = true
		}
	}
	return ids
}

func normalizeDisabledModules(disabled []string, moduleSet map[string]bool) []string {
	seen := make(map[string]bool, len(disabled))
	out := make([]string, 0, len(disabled))
	for _, id := range disabled {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] || !moduleSet[id] {
			continue
		}
		out = append(out, id)
		seen[id] = true
	}
	sort.Strings(out)
	return out
}

func initialContext(targetType, targetValue string) map[modules.ContextKey]bool {
	ctx := make(map[modules.ContextKey]bool)
	if strings.TrimSpace(targetValue) == "" {
		return ctx
	}
	switch targetType {
	case "ip", "ip_range":
		ctx[modules.KeyIPs] = true
	case "url":
		ctx[modules.KeyRootDomain] = true
		ctx[modules.KeyWebEndpoints] = true
	default:
		ctx[modules.KeyRootDomain] = true
	}
	return ctx
}

func missingContext(mod modules.Module, available map[modules.ContextKey]bool, targetType string) []modules.ContextKey {
	missing := make([]modules.ContextKey, 0)
	for _, key := range mod.Preconditions() {
		if contextSatisfied(key, available, targetType) {
			continue
		}
		missing = append(missing, key)
	}
	return missing
}

func contextSatisfied(key modules.ContextKey, available map[modules.ContextKey]bool, targetType string) bool {
	if available[key] {
		return true
	}
	switch key {
	case modules.KeySubdomains:
		return targetType == "url" && available[modules.KeyWebEndpoints] ||
			(targetType == "ip" || targetType == "ip_range") && available[modules.KeyIPs]
	default:
		return false
	}
}

func dependencyReason(missing []modules.ContextKey) string {
	return fmt.Sprintf("blocked by dependency: missing %s", strings.Join(contextLabels(missing), ", "))
}

func contextLabels(keys []modules.ContextKey) []string {
	labels := make([]string, 0, len(keys))
	for _, key := range keys {
		labels = append(labels, string(key))
	}
	sort.Strings(labels)
	return labels
}

func blockedByForMissing(moduleOrder []string, reg *modules.Registry, status map[string]string, disabled map[string]bool, missing []modules.ContextKey) []string {
	seen := make(map[string]bool)
	blockedBy := make([]string, 0)
	for _, moduleID := range moduleOrder {
		mod, ok := reg.Get(moduleID)
		if !ok || !producesAnyContext(mod, missing) {
			continue
		}
		if disabled[moduleID] || status[moduleID] == "dependency" {
			if !seen[moduleID] {
				blockedBy = append(blockedBy, moduleID)
				seen[moduleID] = true
			}
		}
	}
	return blockedBy
}

func producesAnyContext(mod modules.Module, keys []modules.ContextKey) bool {
	for _, produced := range mod.Produces() {
		for _, key := range keys {
			if produced == key {
				return true
			}
		}
	}
	return false
}

func contains(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}
