const pathId = require('../tidb_client/pathId')
const auditCreate = require('../tidb_client/auditCreate')
const request = require('../tidb_client/TiDBCloudClient')
// get a list of clusters
const performList = async (z, bundle) => {
  const response = await request(
    z,
    `https://api.tidbcloud.com/api/v1beta/projects/${pathId(z, bundle.inputData.projectId, 'project')}/clusters`,
    bundle.authData.username,
    bundle.authData.password,
  )
  return response.data.items
}

// find a cluster
const performSearch = async (z, bundle) => {
  const response = await request(
    z,
    `https://api.tidbcloud.com/api/v1beta/projects/${pathId(z, bundle.inputData.projectId, 'project')}/clusters`,
    bundle.authData.username,
    bundle.authData.password,
  )
  for (let i = 0; i < response.data.items.length; i++) {
    if (response.data.items[i].cluster_type === bundle.inputData.clusterType) {
      if (bundle.inputData.clusterName === undefined || response.data.items[i].name === bundle.inputData.clusterName) {
        return [response.data.items[i]]
      }
    }
  }
  return []
}

const rejected = status => Number.isInteger(status) && status >= 400 && status < 500 && status !== 408

// Zapier core 12 serializes the HTTP status into these errors. Never log the payload.
const isRejected = error => {
  try {
    if (error.name !== 'ResponseError' && error.name !== 'AppError') return false
    return rejected(JSON.parse(error.message).status)
  } catch {
    return false
  }
}

const performCreate = async (z, bundle, audit) => {
  audit.outcome = 'unknown'
  const { projectId, clusterName } = bundle.inputData
  audit.outcome = 'validation_failed'
  if (typeof clusterName !== 'string' || !/^[A-Za-z0-9][-A-Za-z0-9]{2,62}[A-Za-z0-9]$/.test(clusterName)) {
    throw new z.errors.Error('Invalid cluster name')
  }

  const url = `https://api.tidbcloud.com/api/v1beta/projects/${pathId(z, projectId, 'project')}/clusters`
  audit.outcome = 'unknown'
  const body = {
    name: clusterName,
    cluster_type: 'DEVELOPER',
    cloud_provider: 'AWS',
    region: bundle.inputData.region,
    config: {
      root_password: bundle.inputData.tidbPassword,
    },
  }
  let response
  try {
    response = await request(z, url, bundle.authData.username, bundle.authData.password, 'POST', body)
  } catch (error) {
    if (isRejected(error)) audit.outcome = 'rejected'
    throw error
  }
  const status = response?.status
  if (Number.isInteger(status) && status >= 200 && status < 300) audit.outcome = 'accepted'
  if (rejected(status)) audit.outcome = 'rejected'
  return {
    id: response.data.id,
    name: clusterName,
  }
}

module.exports = {
  // see here for a full list of available properties:
  // https://github.com/zapier/zapier-platform/blob/master/packages/schema/docs/build/schema.md#resourceschema
  key: 'cluster',
  noun: 'Cluster',

  list: {
    display: {
      label: 'New Cluster',
      description: 'Triggers when a new cluster is created.',
    },
    operation: {
      perform: performList,
      // `inputFields` defines the fields a user could provide
      // Zapier will pass them in as `bundle.inputData` later. They're optional on triggers, but required on searches and creates.
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
        },
      ],
    },
  },

  create: {
    display: {
      label: 'Create Cluster',
      description: 'Creates a new cluster. Only support create a free serverless tier now.',
    },
    operation: {
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
        },
        {
          key: 'clusterName',
          required: true,
          label: 'Cluster Name',
          helpText: 'Use 4–64 ASCII letters, digits or hyphens. Start and end with a letter or digit.',
        },
        {
          key: 'region',
          required: true,
          label: 'Region',
          choices: {
            'us-west-2': 'Oregon (us-west-2)',
            'us-east-1': 'N. Virginia (us-east-1)',
            'ap-southeast-1': 'Singapore (ap-southeast-1)',
            'ap-northeast-1': 'Tokyo (ap-northeast-1)',
            'eu-central-1': 'Frankfurt (eu-central-1)',
          },
        },
        {
          key: 'tidbPassword',
          type: 'password',
          required: true,
          label: 'Serverless Tier Password',
        },
      ],
      perform: auditCreate('create_cluster', performCreate),
      sample: {
        id: 1,
        name: 'test',
      },
    },
  },

  search: {
    display: {
      label: 'Find Cluster',
      description: 'Finds an existing Serverless tier or Dedicated tier.',
    },
    operation: {
      inputFields: [
        {
          key: 'projectId',
          required: true,
          label: 'Project Name',
          dynamic: 'projectList.id.name',
          helpText: 'Select your project name!',
        },
        {
          key: 'clusterType',
          required: true,
          choices: {
            DEVELOPER: 'Serverless tier',
            DEDICATED: 'Dedicated tier',
          },
        },
        {
          key: 'clusterName',
          label: 'Cluster Name',
          required: true,
          helpText: 'The name of the cluster.',
        },
      ],
      perform: performSearch,
    },
  },

  // In cases where Zapier needs to show an example record to the user, but we are unable to get a live example
  // from the API, Zapier will fallback to this hard-coded sample. It should reflect the data structure of
  // returned records, and have obvious placeholder values that we can show to any user.
  // In this resource, the sample is reused across all methods
  sample: {
    id: 1,
    name: 'Test',
    project_id: 1,
    cluster_type: 'DEDICATED',
    cloud_provider: 'AWS',
    region: 'us-west-1',
    create_timestamp: 1656991448,
  },

  // If fields are custom to each user (like spreadsheet columns), `outputFields` can create human labels
  // For a more complete example of using dynamic fields see
  // https://github.com/zapier/zapier-platform/tree/master/packages/cli#customdynamic-fields
  // Alternatively, a static field definition can be provided, to specify labels for the fields
  // In this resource, these output fields are reused across all resources
  outputFields: [],
}
