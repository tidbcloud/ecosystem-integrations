# n8n-nodes-tidb-cloud

## 1.1.0 upgrade notes (unreleased)

Use the cluster DNS name matching the TLS certificate. IP literals and certificates for another host are rejected. Check cluster names and project IDs before provisioning. The optional project restriction and creation outcome logs are described below.

This is an n8n community node. It lets you use TiDB Cloud in your n8n workflows.

[TiDB Cloud](https://tidbcloud.com/) is a MySQL-compatible, fully-managed Database-as-a-Service (DBaaS) that brings everything great about TiDB to your cloud and lets you focus on your applications, not the complexities of your database.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/reference/license/) workflow automation platform. 

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

## Credentials

### Prerequisites

Create a [TiDB Cloud](https://tidbcloud.com/) account.

### Using API Key

1. Access your TiDB Cloud dashboard.
2. Click **Organization** >  **Organization Settings** in the upper-right corner.
3. Click the **API Keys** tab.
4. Click the **Create API Key** button to create a new API Key.
5. Save the created API key for later use in n8n.

For more information, see [TiDB Cloud API Overview](/tidb-cloud/api-overview.md).

Set **Cluster Creation Project ID** to `none` for routine workflows. On a separate provisioning credential, enter the exact project ID as a string.

This restriction is optional. Blank or missing settings preserve provider-side authorization for both existing and new connections. Set a restriction explicitly before sharing a credential. Limit provisioning credentials to administrators and use separate read-only API keys for browsing. These controls govern the named create actions only. Use database grants to prevent general SQL actions from performing administrative work.

Listing projects or clusters only tests read access. TiDB Cloud authorizes creation separately for the selected project. Keep large IDs as strings. Cluster names must contain 4–64 ASCII letters, digits or hyphens and start and end with a letter or digit.

Cluster creation logs only the action and its outcome on a best-effort basis. Check service audit records for the actor, target and final state. Workflow outputs can contain API errors, so restrict access to execution history.

## Support Operation

TiDB Cloud Node acts as a [regular node](https://docs.n8n.io/workflows/nodes/#regular-nodes), and only supports the following five operations.

- **Create Serverless Cluster**: Create a TiDB Cloud Serverless Tier cluster.
- **Execute SQL**: Execute an SQL statement in TiDB.
- **Delete**：Delete rows in TiDB.
- **Insert**: Insert rows in TiDB.
- **Update**: Update rows in TiDB.

## Usage

Here is an example usage, click [here](./doc/example_usage.md) to find more information.

### Database permissions and external input

Use a dedicated database user with only the permissions needed by the workflow, scoped to its tables or database. For example, a lookup workflow needs `SELECT`; do not use the cluster's default administrative account for routine workflows. In **User**, choose **Name** to enter a dedicated username and supply that user's password. Creating a cluster sets its initial root password; it does not require subsequent workflows to use root.

**Execute SQL** runs SQL chosen by the workflow author with the configured database user's permissions. Keep the SQL under the author's control. Do not map an untrusted request to the whole SQL field or interpolate external values into SQL text. Bind external values using **Query Parameters** instead:

- **SQL**: `SELECT id, name FROM users WHERE email = ?`
- **Query Parameters** (expression): `{{ [$json.email] }}`

Query Parameters accepts a JSON array, such as `["alice@example.com"]`, or an expression returning an array. Values bind to `?` placeholders in order, separately for each input item. Placeholders represent values, not table names, column names or SQL fragments. Existing workflows that interpolate external values into SQL must move those values to Query Parameters; adding this field does not automatically secure existing SQL expressions.

Insert, Update and Delete also use prepared statements. Each selected input value occupies one parameter: strings, numbers, booleans and null remain data; objects and arrays are sent as JSON values rather than expanded into SQL assignments or lists. Ensure the destination column supports the supplied value. Missing selected fields still become null. No workflow field names or mappings change, but workflows relying on implicit object/array expansion must supply the intended data explicitly. Delete binds every input item's key in one `IN` predicate; previously only the first key was used.

## Fields Description

Different operations require different fields to be filled in. The following shows the respective field descriptions according to the operation.

### Create Serverless Cluster

- **Credential for TiDB Cloud API**: Only supports TiDB Cloud API key authentication. Refer to [Get TiDB Cloud API Key](#prerequisites-get-tidb-cloud-api-key).
- **Project**: The TiDB Cloud project name.
- **Operation**: The operation of this node. Refer to [Support Operation](#support-operation).
- **Cluster**: The TiDB Cloud cluster name. Enter one name for your new cluster.
- **Region**: The region name. Choose a region where your cluster will be deployed. Usually, choose the region closest to your application deployment.
- **Password**: The root password. Set a password for your new cluster.

### Execute SQL

- **Credential for TiDB Cloud API**: Only supports TiDB Cloud API key authentication. Refer to [Get TiDB Cloud API Key](#prerequisites-get-tidb-cloud-api-key).
- **Project**: The TiDB Cloud project name.
- **Operation**: The operation of this node. Refer to [Support Operation](#support-operation).
- **Cluster**: The TiDB Cloud cluster name.
- **Password**: The password of TiDB Cloud cluster.
- **User**: The username of your TiDB Cloud cluster.
- **Database**: The database name.
- **SQL**: The SQL statement to execute.
- **Query Parameters**: A JSON array of values for `?` placeholders in SQL. Defaults to `[]` for statements without parameters.

### Delete

- **Credential for TiDB Cloud API**: Only supports TiDB Cloud API key authentication. Refer to [Get TiDB Cloud API Key](#prerequisites-get-tidb-cloud-api-key).
- **Project**: The TiDB Cloud project name.
- **Operation**: The operation of this node. Refer to [Support Operation](#support-operation).
- **Cluster**: The TiDB Cloud cluster name. In the Create Serverless Cluster operation, you need to enter one name for your new cluster . While in other operations, you should choose one existing cluster.
- **Password**: The password of TiDB Cloud cluster.
- **User**: The username of your TiDB Cloud cluster.
- **Database**: The database name.
- **Table**: The table name. You can use `From list` mode to choose one or `Name` mode to type table name manually.
- **Delete Key**: The Name of the item's property which decides which rows in the database should be deleted. Item is the data sent from one node to another. A node performs its action on each item of incoming data. For more information about item in n8n, see [n8n documentation](https://docs.n8n.io/workflows/items/).

### Insert

- **Credential for TiDB Cloud API**: Only supports TiDB Cloud API key authentication. Refer to [Get TiDB Cloud API Key](#prerequisites-get-tidb-cloud-api-key).
- **Project**: The TiDB Cloud project name.
- **Operation**: The operation of this node. Refer to [Support Operation](#support-operation).
- **Cluster**: The TiDB Cloud cluster name. In the Create Serverless Cluster operation, you need to enter one name for your new cluster . While in other operations, you should choose one existing cluster.
- **Password**: The password of TiDB Cloud cluster.
- **User**: The username of your TiDB Cloud cluster.
- **Database**: The database name.
- **Table**: The table name. You can use `From list` mode to choose one or `Name` mode to type table name manually.
- **Columns**: The comma-separated list of the input item's property which should used as columns for the new rows. Item is the data sent from one node to another. A node performs its action on each item of incoming data. For more information about item in n8n, see [n8n documentation](https://docs.n8n.io/workflows/items/).

### Update

- **Credential for TiDB Cloud API**: Only supports TiDB Cloud API key authentication. Refer to [Get TiDB Cloud API Key](#prerequisites-get-tidb-cloud-api-key).
- **Project**: The TiDB Cloud project name.
- **Operation**: The operation of this node. Refer to [Support Operation](#support-operation).
- **Cluster**: The TiDB Cloud cluster name. In the Create Serverless Cluster operation, you need to enter one name for your new cluster. While in other operations, you should choose one existing cluster.
- **Password**: The password of TiDB Cloud cluster.
- **User**: The username of your TiDB Cloud cluster.
- **Database**: The database name.
- **Table**: The table name. You can use `From list` mode to choose one or `Name` mode to type table manually.
- **Update Key**: The name of the item's property which decides which rows in the database should be updated. Item is the data sent from one node to another. A node performs its action on each item of incoming data. For more information about item in n8n, see [n8n documentation](https://docs.n8n.io/workflows/items/).
- **Columns**: The comma-separated list of the input item which should used as columns for the rows to update.

## Limitations

1. Normally only one SQL statement is allowed in the **Execute SQL** operation. If you want to execute more than one statement in a single operation, you need to manually enable [`tidb_multi_statement_mode`](https://docs.pingcap.com/tidb/dev/system-variables#tidb_multi_statement_mode-new-in-v4011).
2. The **Delete** and **Update** operation need to specify one field as a key. For example, the `Delete Key` is set to `id`, which is equivalent to executing `delete from table where id = ${item.id}`. Currently, it only supports specifying one key.
3. The **Insert** and **Update** operation need to specify the comma-separated list in the **Columns** field, and the field name must be the same as the input item's property.

## Resources

* [TiDB Cloud API Overview](https://docs.pingcap.com/tidbcloud/api-overview/)
* [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
