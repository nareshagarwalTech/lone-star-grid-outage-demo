"""Storm desk: a Databricks App over the Gold layer.

Lone Star Grid — Demo Utility. Synthetic demo data — fictional utility. Not an EY or Eversource system.
Reads through the app's own service principal and the SQL warehouse granted to it as an app resource.
"""
import os

import pandas as pd
import streamlit as st
from databricks import sql
from databricks.sdk import WorkspaceClient
from databricks.sdk.core import Config

CATALOG = os.getenv("LONESTAR_CATALOG", "workspace")
ASSISTANT = os.getenv("LONESTAR_ASSISTANT_ENDPOINT", f"agents_{CATALOG}-lonestar_ml-app_assistant_agent")
G = f"{CATALOG}.lonestar_gold"
cfg = Config()

st.set_page_config(page_title="Lone Star Grid — Storm desk", layout="wide")
st.warning("Synthetic demo data — fictional utility. Not an EY or Eversource system.")
st.title("Lone Star Grid — Demo Utility · Storm desk")


@st.cache_data(ttl=300)
def query(q: str, params: dict | None = None) -> pd.DataFrame:
    with sql.connect(server_hostname=cfg.host, http_path=f"/sql/1.0/warehouses/{os.environ['DATABRICKS_WAREHOUSE_ID']}",
                     credentials_provider=lambda: cfg.authenticate) as conn, conn.cursor() as cur:
        cur.execute(q, params or {})
        return cur.fetchall_arrow().to_pandas()


desk, ask_tab = st.tabs(["Storm desk", "Ask Lone Star Grid"])
with desk:
    zones = query(f"SELECT zone_name FROM {G}.dim_zone ORDER BY 1").zone_name.tolist()
    zone = st.selectbox("Zone", ["All zones"] + zones)
    where, params = ("", {}) if zone == "All zones" else ("WHERE zone = :zone", {"zone": zone})

    left, right = st.columns([3, 2])
    with left:
        st.subheader("Highest 72-hour outage risk")
        risk = query(f"""SELECT segment_id, feeder_id, zone, round(risk_probability * 100, 2) AS risk_pct, risk_tier,
                                driver_1, driver_2 FROM {G}.segment_risk_latest {where} ORDER BY risk_rank LIMIT 25""", params)
        st.dataframe(risk, hide_index=True, use_container_width=True)
    with right:
        st.subheader("Reliability by year (metric view)")
        mv_where = "" if zone == "All zones" else "WHERE zone_name = :zone"
        rel = query(f"""SELECT year, round(MEASURE(saidi_min), 1) AS saidi_min, round(MEASURE(saifi), 3) AS saifi,
                               round(MEASURE(caidi_min), 1) AS caidi_min
                        FROM {G}.mv_reliability {mv_where} GROUP BY ALL ORDER BY year""", params)
        st.dataframe(rel, hide_index=True, use_container_width=True)
        st.caption("Risk scores are advisory. Switching, dispatch and customer messages stay with the control room.")


# "Ask Lone Star Grid": the Mosaic AI agent over the app's own docs, code and governed data (notebooks 25-26).
# The app's service principal gets CAN_QUERY on the endpoint from notebook 26; nothing here holds a token.
with ask_tab:
    st.caption("Answers about how the app works (architecture, rules, guardrails, data model, Databricks build) "
               "with [path § section] citations. Live numbers come from UC SQL functions.")
    if "chat" not in st.session_state:
        st.session_state.chat = []
    for m in st.session_state.chat:
        st.chat_message(m["role"]).markdown(m["content"])
    if prompt := st.chat_input("Ask about Lone Star Grid, e.g. How does Storm Mode avoid data leakage?"):
        st.chat_message("user").markdown(prompt)
        try:
            with st.spinner("Asking the agent (a scaled-to-zero endpoint can take a few minutes to wake)..."):
                r = WorkspaceClient().api_client.do(
                    "POST", f"/serving-endpoints/{ASSISTANT}/invocations",
                    body={"input": st.session_state.chat[-6:] + [{"role": "user", "content": prompt}]})
            answer = r["output"][-1]["content"][0]["text"]
            tools = (r.get("custom_outputs") or {}).get("tools_used") or []
            if tools:
                answer += "\n\n_Tools: " + ", ".join(dict.fromkeys(tools)) + "_"
        except Exception as e:  # endpoint torn down between demos
            answer = (f"The assistant endpoint `{ASSISTANT}` is not available ({type(e).__name__}). Run "
                      f"`databricks bundle run app_assistant` to deploy it.")
        st.session_state.chat += [{"role": "user", "content": prompt}, {"role": "assistant", "content": answer}]
        st.chat_message("assistant").markdown(answer)
