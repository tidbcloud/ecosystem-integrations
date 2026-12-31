import {IAuthenticateGeneric, ICredentialTestRequest, ICredentialType, INodeProperties} from 'n8n-workflow';

export class TiDBCloudApi implements ICredentialType {
	name = 'tiDBCloudApi';
	displayName = 'TiDB Cloud API';
	documentationUrl = 'https://github.com/tidbcloud/ecosystem-integrations/n8n-nodes-tidb-cloud.git#credentials`';
	properties: INodeProperties[] = [
		{
			displayName: 'Public Key',
			name: 'publicKey',
			type: 'string',
			default: '',
		},
		{
			displayName: 'Private Key',
			name: 'privateKey',
			type: 'string',
			default: '',
			typeOptions: {
				password: true,
			},
		},
		{
			displayName: 'Cluster Creation Project ID',
			name: 'provisioningProject',
			type: 'string',
			default: '',
			description: 'Leave blank to use API key permissions, enter none to block creation, or specify an allowed project ID.',
		},
	];
}
