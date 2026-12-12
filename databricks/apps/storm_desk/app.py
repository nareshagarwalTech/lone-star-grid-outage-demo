"""Storm desk: a Databricks App over the Gold layer.

Lone Star Grid — Demo Utility. Synthetic demo data — fictional utility. Not an EY or Eversource system.
Reads through the app's own service principal and the SQL warehouse granted to it as an app resource.
"""
import os

import pandas as pd
import streamlit as st
from databricks import sql
from databricks.sdk.core import Config

CATALOG = os.getenv("LONESTAR_CATALOG", "workspace")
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
