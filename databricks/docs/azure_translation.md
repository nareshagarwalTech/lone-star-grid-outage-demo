# Running this on Azure Databricks

_Synthetic demo data — fictional utility. Not an EY or Eversource system._

The demo workspace is Databricks on AWS. Everything in the bundle is Databricks-native (Unity Catalog, Lakeflow
Jobs and Declarative Pipelines, Vector Search, Model Serving, Agent Framework, MLflow), so the notebooks and
`databricks.yml` run unchanged on Azure Databricks. What changes is the cloud layer around the workspace.

| Concern | This demo (AWS) | Azure Databricks |
|---|---|---|
| Identity | Databricks users and groups, OAuth for the CLI | **Microsoft Entra ID** with SCIM provisioning of users and groups; CI/CD signs in as a service principal (workload identity federation from GitHub Actions or Azure DevOps, no stored secrets) |
| Storage | S3 bucket behind the metastore; UC Volumes | **ADLS Gen2** with hierarchical namespace; a UC **storage credential** backed by an Azure Databricks **access connector** (managed identity) and **external locations** per container |
| Network | Default workspace networking | **VNet injection**, **Private Link** for the front end (users, CLI) and back end (compute to control plane), Private Endpoints on ADLS and Key Vault, no public IP on compute, firewall-restricted egress |
| Classic compute | Serverless by default; one job cluster (autoscale 1–3, spot workers with fallback) and a single-node interactive cluster | Same bundle: `azure_attributes` with `SPOT_WITH_FALLBACK_AZURE` and `first_on_demand: 1` instead of `aws_attributes`; Azure VM node types (e.g. `Standard_D4ds_v5`); cluster policies per team |
| Serverless egress | Default | Network connectivity configuration (NCC) with private endpoints to ADLS, SQL Server and other sources |
| Secrets | Databricks secret scope | Secret scope **backed by Azure Key Vault** |
| Environments | One workspace, bundle targets `dev` and `demo` | Separate **dev / test / prod workspaces**, each bound to its own catalog (`lsg_dev`, `lsg_test`, `lsg_prod`) with workspace-catalog binding, one metastore per region |
| Legacy sources | Simulated SQL Server CDC and ADX tables | **Lakehouse Federation** to Azure SQL / SQL Server (foreign catalog), Lakeflow Connect for SQL Server CDC ingestion, and the ADX Spark connector or ADX continuous export to ADLS for telemetry |
| Streaming ingestion | Auto Loader on Volumes | Auto Loader on ADLS; **Event Hubs** (Kafka endpoint) for SCADA and meter events |
| LLMs | Databricks-hosted foundation models | The same, or **Azure OpenAI** through an external-model serving endpoint governed by AI Gateway |
| Monitoring | System tables, Lakehouse Monitoring | Same, plus Azure Monitor diagnostic logs for the workspace |
| Cost | `system.billing` views, tags | Same, plus Azure Cost Management on the workspace's managed resource group tags |

## Migration pathway on Azure

1. Create a UC **connection** to the SQL Server and a **foreign catalog** (`legacy_mssql`). Federated queries give
   a zero-copy read for discovery and for the dual-run comparison.
2. Turn on SQL Server CDC on the tables to migrate (or use Lakeflow Connect's SQL Server connector, which reads the
   change tables for you). Point `migration_lib.TABLES[...]["source"]` and `["changes"]` at the foreign catalog.
3. Run the `migration` job per table: initial load at the max LSN, incremental MERGE rounds, dual-run validation,
   then cutover of the consumer view. Keep the SQL Server table read-only but available through the rollback
   window, then decommission it.
4. For ADX, either query it through the Kusto Spark connector with an `ingestion_time()` watermark, or set up ADX
   continuous export to ADLS and let Auto Loader pick up the files.

```sql
-- Azure: federation to the legacy SQL Server (run once by an admin)
CREATE CONNECTION legacy_mssql_conn TYPE sqlserver
  OPTIONS (host 'legacy-sql.internal.example', port '1433', user secret('lsg', 'mssql_user'),
           password secret('lsg', 'mssql_password'));
CREATE FOREIGN CATALOG legacy_mssql USING CONNECTION legacy_mssql_conn OPTIONS (database 'MaintenanceDB');
SELECT count(*) FROM legacy_mssql.dbo.InspectionFindings;
```

## Bundle targets for three workspaces

```yaml
targets:
  dev:  { mode: development, workspace: { host: https://adb-<dev>.azuredatabricks.net },  variables: { catalog: lsg_dev } }
  test: { workspace: { host: https://adb-<test>.azuredatabricks.net }, variables: { catalog: lsg_test },
          run_as: { service_principal_name: <test-sp-app-id> } }
  prod: { mode: production, workspace: { host: https://adb-<prod>.azuredatabricks.net }, variables: { catalog: lsg_prod },
          run_as: { service_principal_name: <prod-sp-app-id> } }
```

Promotion is PR → deploy `dev` → integration tests and the agent eval gate on `test` → deploy `prod` from `main`
with an approval on the GitHub or Azure DevOps environment.
