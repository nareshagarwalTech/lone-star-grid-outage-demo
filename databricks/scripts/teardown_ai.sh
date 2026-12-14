#!/usr/bin/env bash
# Tear down the always-on / billable AI pieces after a demo (cost rule: keep the demo account near $0 idle).
#   DATABRICKS_CONFIG_PROFILE=lonestar databricks/scripts/teardown_ai.sh            # delete everything below
#   DATABRICKS_CONFIG_PROFILE=lonestar databricks/scripts/teardown_ai.sh --keep-serving
# Deletes: the Vector Search indexes (SOPs, equipment manuals, Ask Lone Star Grid app docs) and endpoint (bill per hour while they exist) and, unless --keep-serving,
# the agent and model serving endpoints (they scale to zero, so keeping them costs ~nothing idle).
# Keeps: Delta tables, UC models/versions, MLflow experiments and eval runs, so `bundle run ai_agent` rebuilds it all.
set -uo pipefail
CATALOG="${CATALOG:-workspace}"
VS_ENDPOINT="${VS_ENDPOINT:-lonestar-vs}"
INDEX="${CATALOG}.lonestar_ml.sop_chunks_index"
AGENT_ENDPOINT="agents_${CATALOG}-lonestar_ml-storm_briefing_agent"
FIELD_ENDPOINT="agents_${CATALOG}-lonestar_ml-field_tech_agent"
MANUAL_INDEXES=("${CATALOG}.lonestar_docs.manual_chunks_index" "${CATALOG}.lonestar_docs.manual_chunks_fixed_index"
                "${CATALOG}.lonestar_docs.app_doc_chunks_index")
APP_ASSISTANT_ENDPOINT="agents_${CATALOG}-lonestar_ml-app_assistant_agent"
RISK_ENDPOINT="lonestar-outage-risk"
KEEP_SERVING=false
[[ "${1:-}" == "--keep-serving" ]] && KEEP_SERVING=true

del() { echo "-> $*"; "$@" >/dev/null 2>&1 && echo "   deleted" || echo "   not found / already gone"; }

del databricks vector-search-indexes delete-index "$INDEX"
for idx in "${MANUAL_INDEXES[@]}"; do del databricks vector-search-indexes delete-index "$idx"; done
del databricks vector-search-endpoints delete-endpoint "$VS_ENDPOINT"
# Databricks App: stopping it ends compute billing; the app and its URL stay for the next demo.
echo "-> databricks apps stop lonestar-storm-desk"
databricks apps stop lonestar-storm-desk --no-wait >/dev/null 2>&1 && echo "   stopping" || echo "   not found / already stopped"
# Lakebase: make sure the compute scales to zero after 5 idle minutes (the default is 24 hours).
echo "-> Lakebase lonestar-ops: scale to zero after 300s"
databricks postgres update-endpoint projects/lonestar-ops/branches/production/endpoints/primary spec.suspension \
  --json '{"spec":{"endpoint_type":"ENDPOINT_TYPE_READ_WRITE","suspend_timeout_duration":"300s"}}' >/dev/null 2>&1 \
  && echo "   set" || echo "   not found"
if ! $KEEP_SERVING; then
  del databricks serving-endpoints delete "$AGENT_ENDPOINT"
  del databricks serving-endpoints delete "$FIELD_ENDPOINT"
  del databricks serving-endpoints delete "$APP_ASSISTANT_ENDPOINT"
  del databricks serving-endpoints delete "$RISK_ENDPOINT"
fi

echo
echo "Still present (should be empty unless --keep-serving):"
databricks vector-search-endpoints list-endpoints -o json 2>/dev/null | python3 -c "import json,sys; d=json.load(sys.stdin); print('  vector search:', [e['name'] for e in (d if isinstance(d,list) else d.get('endpoints',[]))])" || true
databricks serving-endpoints list -o json 2>/dev/null | python3 -c "import json,sys; d=json.load(sys.stdin); print('  serving:', [e['name'] for e in d if not e['name'].startswith('databricks-')])" || true
