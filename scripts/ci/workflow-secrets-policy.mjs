/**
 * Guards release workflows: publish credentials and contents:write must not
 * coexist with steps that run repo scripts, devDependencies, or npx.
 */

const PUBLISH_CREDENTIAL_RE =
  /(?:NODE_AUTH_TOKEN|NPM_TOKEN)\s*:|secrets\.NPM_TOKEN|id-token:\s*write/;

const CONTENTS_WRITE_RE = /contents:\s*write/;

const UNTRUSTED_STEP_RE =
  /\bnpx\b|\bnpm\s+ci\b|\bnpm\s+run\b|\bnpm\s+test\b|\bnpm\s+exec\b/;

/**
 * @param {string} workflowYaml
 * @returns {{ ok: true } | { ok: false; violations: string[] }}
 */
export function checkWorkflowSecretsPolicy(workflowYaml) {
  const violations = [];
  const jobs = splitJobs(workflowYaml);

  for (const [jobName, jobBody] of jobs) {
    const jobHasPublishCred = PUBLISH_CREDENTIAL_RE.test(jobBody);
    const jobHasContentsWrite = CONTENTS_WRITE_RE.test(jobBody);

    if (!jobHasPublishCred && !jobHasContentsWrite) {
      continue;
    }

    const steps = splitSteps(jobBody);
    for (const [stepIndex, stepBody] of steps) {
      if (!stepRunsUntrustedCode(stepBody)) {
        continue;
      }
      const reasons = [];
      if (jobHasPublishCred) {
        reasons.push("publish credential or id-token: write");
      }
      if (jobHasContentsWrite) {
        reasons.push("contents: write");
      }
      violations.push(
        `job "${jobName}" step ${stepIndex + 1}: untrusted npm/npx step while job has ${reasons.join(" and ")}`,
      );
    }
  }

  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}

/**
 * @param {string} workflowYaml
 * @returns {{ ok: true } | { ok: false; violations: string[] }}
 */
export function checkVersionReleaseForkGuards(workflowYaml) {
  const violations = [];
  if (!/^name:\s*Version and release/m.test(workflowYaml)) {
    return { ok: true };
  }

  if (!/workflow_run\.event\s*==\s*['"]push['"]/.test(workflowYaml)) {
    violations.push(
      'release workflow missing workflow_run.event == "push" guard',
    );
  }
  if (
    !/workflow_run\.head_repository\.full_name\s*==\s*github\.repository/.test(
      workflowYaml,
    )
  ) {
    violations.push(
      "release workflow missing head_repository.full_name == github.repository guard",
    );
  }

  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}

function stepRunsUntrustedCode(stepBody) {
  if (/uses:\s*actions\/setup-node/m.test(stepBody)) {
    return false;
  }
  const runBlocks = [
    ...stepBody.matchAll(/run:\s*\|\s*([\s\S]*?)(?=\n\s{6}\S|\n\s{4}\S|$)/g),
  ];
  for (const [, block] of runBlocks) {
    if (UNTRUSTED_STEP_RE.test(block)) {
      return true;
    }
  }
  const inlineRuns = [...stepBody.matchAll(/run:\s*(.+)$/gm)];
  for (const [, line] of inlineRuns) {
    if (UNTRUSTED_STEP_RE.test(line)) {
      return true;
    }
  }
  return false;
}

/** @returns {[string, string][]} */
function splitJobs(yaml) {
  const jobsIdx = yaml.indexOf("\njobs:");
  if (jobsIdx === -1) {
    return [];
  }
  const body = yaml.slice(jobsIdx + "\njobs:".length);
  const jobStarts = [...body.matchAll(/^ {2}([a-zA-Z0-9_-]+):\s*$/gm)];
  const out = [];
  for (let i = 0; i < jobStarts.length; i += 1) {
    const name = jobStarts[i][1];
    const start = jobStarts[i].index ?? 0;
    const end = jobStarts[i + 1]?.index ?? body.length;
    out.push([name, body.slice(start, end)]);
  }
  return out;
}

/** @returns [number, string][] */
function splitSteps(jobBody) {
  const stepsIdx = jobBody.indexOf("\n    steps:");
  if (stepsIdx === -1) {
    return [];
  }
  const body = jobBody.slice(stepsIdx);
  const stepStarts = [...body.matchAll(/^ {6}- /gm)];
  const out = [];
  for (let i = 0; i < stepStarts.length; i += 1) {
    const start = stepStarts[i].index ?? 0;
    const end = stepStarts[i + 1]?.index ?? body.length;
    out.push([i, body.slice(start, end)]);
  }
  return out;
}
