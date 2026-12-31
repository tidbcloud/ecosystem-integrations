# User Guide

See [Integrate TiDB Cloud with Zapier](https://docs.pingcap.com/tidbcloud/integrate-tidbcloud-with-zapier)

Use a dedicated database user with only the permissions needed by the Zap, scoped to its tables or database. Replace the default **TiDB User** with that username and use its password; avoid the cluster's default administrative account for routine workflows.

**Create Table** accepts one CREATE TABLE statement, including string defaults, indexes, constraints and table options. Use an unqualified table name with an explicit table scope. TiDB executable comments are accepted inside table definitions. They are rejected before the column list and after the statement terminator. Only whitespace and ordinary comments may follow the final semicolon. **Custom Query** runs with the configured database user's permissions. Keep **Query** and **Table DDL** under the author's control. Do not map untrusted webhook, email or form data into those fields or concatenate it into SQL. Use the structured row actions and search for external data values instead. Restrict access to editing Zaps and their connection settings.

Set **Create Permission** to `none` for routine Zaps. Use separate connections for each management task. Enter `cluster:PROJECT_ID` for provisioning, `database:HOST:PORT/DB` for creating one database or `table:HOST:PORT/DB` for creating tables in that database. Host, port and database must match the action inputs exactly.

This restriction is optional. Blank or missing settings preserve provider-side authorization for both existing and new connections. Set a restriction explicitly before sharing a credential. Limit provisioning credentials to administrators and use separate read-only API keys for browsing. These controls govern the named create actions only. Use database grants to prevent general SQL actions from performing administrative work.

Listing projects or clusters only tests read access. TiDB Cloud checks the API key again when creating a cluster in the selected project. Use 4–64 ASCII letters, digits or hyphens for cluster names and start and end with a letter or digit. Keep large IDs as strings.

**Create Database** quotes the entire database name as one identifier. Both database and table creation use the configured TiDB connection and its database grants. Project selection supplies connection defaults. Check the actual host and user before enabling a Zap.

Cluster, database and table creation emit best-effort action and outcome logs. Success means the action returned successfully, including when a database already existed. Use service and database audit records to verify who changed which resource.

# Dev Guide

### Requirements

You need nodejs14 and zapier CLI to develop the zapier-tidbcloud.

See [zapier-platform](https://github.com/zapier/zapier-platform/blob/master/packages/cli/README.md) for more details.

### How to fmt

```
npm i -g @sane-fmt/wasm32-wasi
```

```
cd zapier
sane-fmt --write
```

### How to test

See [test/README.md](test/README.md) for more details.


### How to manage version

See [Deploying an App Version](https://github.com/zapier/zapier-platform/blob/master/packages/cli/README.md#deploying-an-app-version) for more details.

### How to release

> Warning
> - Do not push to zapier for your every change! Only push it when you want to release a new version.
> - Do not push a new App to zapier!

1. Ask cloud ecosystem team to add you to the zapier-tidbcloud team

2. List the App you can administer

```
zapier integrations
```

3. Lists and links a selected app in Zapier to your current folder

```
zapier link
```

4. Change version in `package.json` and build

```
npm install
```

6. Push to Zapier (it is private and will not push to production)

```
zapier push
```

6. Release (mark a version as the "production" version)

```
zapier promote ${version}
```

7. Migrate (migrate a version to a new version)

```
 zapier migrate ${old_version} ${new_version}
```
