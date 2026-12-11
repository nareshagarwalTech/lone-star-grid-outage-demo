#!/usr/bin/env bash
# Deploy the Lone Star Grid medallion notebooks + job to a Databricks workspace (synthetic demo data only).
#   ./databricks/deploy.sh            # upload notebooks, create/update the job
#   ./databricks/deploy.sh --run      # ...and run it once, waiting for the result
# Auth: a Databricks CLI profile (default "lonestar"); override with DATABRICKS_CONFIG_PROFILE.
set -euo pipefail
export DATABRICKS_CONFIG_PROFILE="${DATABRICKS_CONFIG_PROFILE:-lonestar}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
JOB_NAME="Lone Star Grid - medallion pipeline"

USER_NAME="$(databricks current-user me -o json | python3 -c 'import json,sys; print(json.load(sys.stdin)["userName"])')"
ROOT="/Workspace/Users/${USER_NAME}/lonestar"
echo "Deploying to ${ROOT}"

databricks workspace mkdirs "${ROOT}/lsg_gen"
# The generator is reused as-is from the app, imported as plain workspace files (a Python package).
printf '' > "${TMPDIR:-/tmp}/lsg_init.py"
databricks workspace import "${ROOT}/lsg_gen/__init__.py" --file "${TMPDIR:-/tmp}/lsg_init.py" --format AUTO --overwrite
for f in generators.py topology.py; do
  databricks workspace import "${ROOT}/lsg_gen/${f}" --file "${REPO}/api/domain/${f}" --format AUTO --overwrite
done
for nb in "${HERE}"/notebooks/*.py; do
  name="$(basename "${nb}" .py)"
  databricks workspace import "${ROOT}/${name}" --file "${nb}" --language PYTHON --format SOURCE --overwrite
done

JOB_JSON="$(python3 - "${ROOT}" "${JOB_NAME}" <<'PY'
import json, sys
root, name = sys.argv[1], sys.argv[2]
steps = [("land_raw", "00_land_raw"), ("bronze_autoloader", "01_bronze_autoloader"),
         ("silver", "02_silver"), ("gold", "03_gold"), ("train_model", "04_train_model")]
tasks = []
for i, (key, nb) in enumerate(steps):
    t = {"task_key": key, "notebook_task": {"notebook_path": f"{root}/{nb}", "source": "WORKSPACE",
                                             "base_parameters": {"catalog": "workspace"}},
         "timeout_seconds": 3600}
    if i:
        t["depends_on"] = [{"task_key": steps[i - 1][0]}]
    tasks.append(t)
print(json.dumps({"name": name, "tasks": tasks, "max_concurrent_runs": 1,
                  "tags": {"project": "lonestar-grid-demo", "data": "synthetic"}}))
PY
)"

JOB_ID="$(databricks jobs list --name "${JOB_NAME}" -o json | python3 -c 'import json,sys; j=json.load(sys.stdin); print(j[0]["job_id"] if j else "")')"
if [[ -z "${JOB_ID}" ]]; then
  JOB_ID="$(databricks jobs create --json "${JOB_JSON}" -o json | python3 -c 'import json,sys; print(json.load(sys.stdin)["job_id"])')"
  echo "Created job ${JOB_ID}"
else
  databricks jobs reset --json "{\"job_id\": ${JOB_ID}, \"new_settings\": ${JOB_JSON}}"
  echo "Updated job ${JOB_ID}"
fi

if [[ "${1:-}" == "--run" ]]; then
  databricks jobs run-now "${JOB_ID}" --timeout 60m
fi
