import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import YAML from "yaml";
import { detectProject } from "./detector.ts";
import { getAgentsPath, getConfigPath, getProgressPath, getRalphyDir, getSkillsDir } from "./loader.ts";
import type { RalphyConfig } from "./types.ts";

/**
 * Create the default config YAML content
 */
function createConfigContent(detected: ReturnType<typeof detectProject>): string {
	return `# Ralphy Configuration
# https://github.com/michaelshimeles/ralphy

# Project info (auto-detected, edit if needed)
project:
  name: "${escapeYaml(detected.name)}"
  language: "${escapeYaml(detected.language || "Unknown")}"
  framework: "${escapeYaml(detected.framework)}"
  description: ""  # Add a brief description

# Commands (auto-detected from package.json/pyproject.toml)
commands:
  test: "${escapeYaml(detected.testCmd)}"
  lint: "${escapeYaml(detected.lintCmd)}"
  build: "${escapeYaml(detected.buildCmd)}"

# Rules - instructions the AI MUST follow
# These are injected into every prompt
rules:
  - "ADHERE TO ${getAgentsPath()} ABOVE ALL ELSE."
  - "IMPORTANT: use ${getSkillsDir()}/ralphy-task/SKILL.md to guide your task execution."
  - "BEFORE ANY OTHER ACTION, OUTPUT YOUR UNDERSTANDING OF ${getAgentsPath()} AND YOUR RESPONSES TO THE QUESTIONS (if any)."

  # Examples:
  # - "Always use TypeScript strict mode"
  # - "Follow the error handling pattern in src/utils/errors.ts"
  # - "All API endpoints must have input validation with Zod"
  # - "Use server actions instead of API routes in Next.js"
  #
  # Skills/playbooks (optional):
  # - "Before coding, read and follow any relevant skill/playbook docs under .opencode/skills, .claude/skills, or .github/skills."

# Boundaries - files/folders the AI should not modify
boundaries:
  never_touch:
    - "${getRalphyDir()}/config.yaml"

    # Examples:
    # - "src/legacy/**"
    # - "migrations/**"
    # - "*.lock"
`;
}

/**
 * Create the ralphy-spec SKILL.md content
 */
function createSpecSkillContent(detected: ReturnType<typeof detectProject>): string {
	return `
---
name: ralphy-spec
description: Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.
---

Plan and draft a PRD and task breakdowns for ONE entry from the backlog.

## Variables
BACKLOG_LIST = ${getRalphyDir()}/backlog.json
PRD_DOC = ${getRalphyDir()}plans/<id>.prd.md (where <id> is the "id" field in the backlog entry)
TASK_LIST = ${getRalphyDir()}plans/<id>.tasks.json (where <id> is the "id" field in the backlog entry)
BACKLOG_BRANCH = backlog/<id> (where <id> is the "id" field in the backlog entry)

## Steps
1. Study BACKLOG_LIST and pick then most important thing to do
2. Create the PRD_DOC. Interview the user for any unclear details before drafting.
3. Break down the PRD into a set of tasks with success criteria and save to TASK_LIST. 
3.1. Assign parallel_group numbers to each task to enable parallel execution whenever possible, else set to 0.
5. Ask for user confirmation to git branch out BACKLOG_BRANCH. Once confirmed, create the branch and commit PRD_DOC and TASK_LIST to the repo.
6. Return only the command below to run ralphy with the generated PRD_DOC and TASK_LIST. Do not include any other text.
\`\`\`bash
ralphy --opencode --json <TASK_LIST path> --base-branch <BACKLOG_BRANCH> --branch-per-task --parallel --max-parallel 5 --sandbox -v
\`\`\`

\`\`\`json
{
  "tasks": [
    {
      "title": "create auth",
      "completed": false,
      "parallel_group": 1,
      "description": "Optional details"
    }
  ]
}
\`\`\`
`;
}


function createRalphyTaskContent(): string {
	return `
---
name: ralphy-task
description: Describe what this skill does and when to use it. Include keywords that help agents identify relevant tasks.
---

Grab a task from the TASK_LIST and follow the instructions below to complete it.

## Variables
BACKLOG_LIST = ${getRalphyDir()}/backlog.json
BACKLOG_BRANCH = backlog/<id> (where <id> is the "id" field in the backlog entry)
PRD_DOC = ${getRalphyDir()}plans/<id>.prd.md (where <id> is the "id" field in the backlog entry)
TASK_LIST = ${getRalphyDir()}plans/<id>.tasks.json (where <id> is the "id" field in the backlog entry)
TASK_BRANCH = task/<task_title> (where <task_title> is the "title" field in the task entry)
PROGRESS_FILE = ${getRalphyDir()}progress.txt

## Definitions
- ABORT IMMEDIATELY: Stop all current operations and exit the task branch without making any changes. Kill the agent here.
- COMPLETED TASK: A task is considered completed when the <task_title> is updated in PROGRESS_FILE and the task status is updated to completed in TASK_LIST.
- PICKED TASK: A task is considered picked when you have switched to its TASK_BRANCH. This serves as a HARD LOCK for the specific task to prevent conflicts with other agents. You SHOULD only pick a task that is not a COMPLETED TASK. Once picked, you MUST work on the task and follow the SOP below to complete it. You MUST NOT pick another task without completing the PICKED TASK. You MUST NOT abandon a PICKED TASK until it is a COMPLETED TASK.

## STANDARD OPERATING PROCEDURE (SOP) FOR WORKING ON A TASK
IMPORTANT: DO NOT DEVIATE FROM THIS SOP. FOLLOW EACH STEP IN ORDER. DO NOT SKIP ANY STEP. FAILURE TO FOLLOW THIS SOP WILL RESULT IN YOUR DEATH. WHEN INDICATED WITH "ANS", OUTPUT YOUR ANSWER IN THE FORMAT OF "Q1: <your answer to question 1>, Q2: <your answer to question 2>, ...". WHEN INDICATED WITH "OUTPUT", OUTPUT THE REQUESTED INFORMATION IN THE FORMAT SPECIFIED.

1. Git switch to BACKLOG_BRANCH. If BACKLOG_BRANCH does not exist, ABORT IMMEDIATELY.
2. PICK ONE TASK from TASK_LIST that is not marked as completed to work on.  
   (ANS: Output the title and id of the task you picked).  
   If all tasks are completed, EXIT the agent here.
3. Check if the TASK_BRANCH for the task you picked already exists.  
   If it does, ABORT IMMEDIATELY to avoid conflicts and pick another task, repeating check 2.  
   (ANS: Output yes or no for whether the TASK_BRANCH already exists, and whether you are aborting to pick another task)
4. If the TASK_BRANCH does not exist, create a new TASK_BRANCH from BACKLOG_BRANCH and switch to it.  
   This serves as a HARD LOCK for the specific task to prevent conflicts with other agents.
5. Now you should be on the TASK_BRANCH for the PICKED TASK.  
   You MUST work on the task according to its description and success criteria.  
   You MUST NOT pick another task without completing the PICKED TASK.  
   You MUST NOT abandon a PICKED TASK until it is a COMPLETED TASK.
   (ANS: Acknowledge that you understand the task description and success criteria, and outline your plan to work on the task step by step)

### Testing, Linting, and Committing the COMPLETED TASK
IMPORTANT: DO NOT SPIN UP DOCKER CONTAINERS, DEVCONTAINERS FOR TESTING AND LINTING

#### RULES:
1. Lint ONLY the files you created/updated with the following command:
\`\`\`bash
devcontainer exec --workspace-folder . bash -lc "uv run black src/ tests/ && uv run ruff check --fix src/ tests/"
\`\`\`

2. Test ONLY the test files you created/updated with the following command:
\`\`\`bash
devcontainer exec --workspace-folder . uv run pytest
\`\`\`

3. Update PROGRESS_FILE with the task title.
4. Update TASK_LIST with the task status as completed, and include a concise summary of the implementation and any important details for future contributors to know.
5. Git commit your changes in TASK_BRANCH with a commit message that includes the task title and id, and merge the TASK_BRANCH back to BACKLOG_BRANCH.
`;
}


/**
 * Create the default AGENTS.md content
 */
function createAgentsContent(detected: ReturnType<typeof detectProject>): string {
	return `
# HARD RULES
These rules are NON-NEGOTIABLE. Breaking any of these rules will result in immediate termination of the agent.
- Do not install anything locally without explicit permission.	
- Do NOT git push to the remote repository without explicit permission.	
	
# PLANNING A SPEC
REFER TO ${getSkillsDir()}/ralphy-spec/SKILL.md

# WORKING ON A TASK
REFER TO ${getSkillsDir()}/ralphy-task/SKILL.md
`;
}

/**
 * Escape a value for safe YAML string
 */
function escapeYaml(value: string | undefined | null): string {
	return (value || "").replace(/"/g, '\\"');
}

/**
 * Initialize the .ralphy directory with config files
 */
export function initConfig(workDir = process.cwd()): {
	created: boolean;
	detected: ReturnType<typeof detectProject>;
} {
	const ralphyDir = getRalphyDir(workDir);
	const skillsDir = getSkillsDir(workDir);
	const configPath = getConfigPath(workDir);
	const progressPath = getProgressPath(workDir);
	const agentsPath = getAgentsPath(workDir);

	// Detect project settings
	const detected = detectProject(workDir);

	// Create directory if it doesn't exist
	if (!existsSync(ralphyDir)) {
		mkdirSync(ralphyDir, { recursive: true });
	}
	if (!existsSync(skillsDir)) {
		mkdirSync(skillsDir, { recursive: true });
	}

	// Create config file
	const configContent = createConfigContent(detected);
	writeFileSync(configPath, configContent, "utf-8");
	
	// Create progress file
	writeFileSync(progressPath, "# Ralphy Progress Log\n\n", "utf-8");
	
	// Create backlog file
	const backlogPath = `${ralphyDir}/backlog.json`;
	writeFileSync(backlogPath, "[]", "utf-8");

	// Create plans directory
	const plansDir = `${ralphyDir}/plans`;
	if (!existsSync(plansDir)) {
		mkdirSync(plansDir, { recursive: true });
	}

	// Create agent skills
	// ralphy-spec skill
	const specSkillDir = `${skillsDir}/ralphy-spec`;
	if (!existsSync(specSkillDir)) {
		mkdirSync(specSkillDir, { recursive: true });
	}
	const specSkillPath = `${specSkillDir}/SKILL.md`;
	const specSkillContent = createSpecSkillContent(detected);
	if (!existsSync(specSkillPath)) {
		writeFileSync(
			specSkillPath,
			specSkillContent,
			"utf-8",
		);
	}

	// ralphy-task skill
	const taskSkillDir = `${skillsDir}/ralphy-task`;
	if (!existsSync(taskSkillDir)) {
		mkdirSync(taskSkillDir, { recursive: true });
	}
	const taskSkillPath = `${taskSkillDir}/SKILL.md`;
	const taskSkillContent = createRalphyTaskContent();
	if (!existsSync(taskSkillPath)) {
		writeFileSync(
			taskSkillPath,
			taskSkillContent,
			"utf-8",
		);
	}

	// Create agents file
	const agentsContent = createAgentsContent(detected);
	writeFileSync(agentsPath, agentsContent, "utf-8");

	return { created: true, detected };
}

/**
 * Add a rule to the config
 */
export function addRule(rule: string, workDir = process.cwd()): void {
	const configPath = getConfigPath(workDir);

	if (!existsSync(configPath)) {
		throw new Error(`No config found. Run 'ralphy --init' first.`);
	}

	const content = readFileSync(configPath, "utf-8");
	const parsed = YAML.parse(content) as RalphyConfig;

	// Ensure rules array exists
	if (!parsed.rules) {
		parsed.rules = [];
	}

	// Add the rule
	parsed.rules.push(rule);

	// Write back
	writeFileSync(configPath, YAML.stringify(parsed), "utf-8");
}

/** Queue for batching progress writes */
const progressWriteQueue: Map<string, string[]> = new Map();
let flushTimeout: ReturnType<typeof setTimeout> | null = null;

/**
 * Flush all pending progress writes to disk
 */
async function flushProgressWrites(): Promise<void> {
	if (progressWriteQueue.size === 0) return;

	const entries = [...progressWriteQueue.entries()];
	progressWriteQueue.clear();
	flushTimeout = null;

	for (const [path, lines] of entries) {
		try {
			await appendFile(path, lines.join(""), "utf-8");
		} catch {
			// Ignore write errors for progress logging
		}
	}
}

/**
 * Schedule a flush of progress writes (debounced)
 */
function scheduleFlush(): void {
	if (flushTimeout) return;
	flushTimeout = setTimeout(() => {
		void flushProgressWrites();
	}, 100); // Batch writes within 100ms window
}

/**
 * Log a task to the progress file (async, batched)
 *
 * Performance optimized: uses async I/O and batches writes within 100ms windows
 * to reduce file system contention in parallel mode.
 */
export function logTaskProgress(
	task: string,
	status: "completed" | "failed",
	workDir = process.cwd(),
): void {
	const progressPath = getProgressPath(workDir);

	if (!existsSync(progressPath)) {
		return;
	}

	const timestamp = new Date().toISOString().slice(0, 16).replace("T", " ");
	const icon = status === "completed" ? "✓" : "✗";
	const line = `- [${icon}] ${timestamp} - ${task}\n`;

	// Add to write queue
	const existing = progressWriteQueue.get(progressPath) || [];
	existing.push(line);
	progressWriteQueue.set(progressPath, existing);

	// Schedule async flush
	scheduleFlush();
}

/**
 * Force flush all pending progress writes immediately
 * Call this before process exit to ensure all writes are persisted
 */
export async function flushAllProgressWrites(): Promise<void> {
	if (flushTimeout) {
		clearTimeout(flushTimeout);
		flushTimeout = null;
	}
	await flushProgressWrites();
}
