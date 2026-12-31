const assert = require('assert').strict;
const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');
const mysql = require('mysql2/promise');
const urllib = require('urllib');
const mysqlDirectory = path.dirname(require.resolve('mysql2'));
const ExecutePacket = require(path.join(mysqlDirectory, 'lib/packets/execute'));
const types = require(path.join(mysqlDirectory, 'lib/constants/types'));

function assertJsonParameter(value) {
	const packet = new ExecutePacket(1, [value], 45, 'local').toPacket();
	// Skip the packet header, command, statement ID, flags and iteration count.
	packet.offset = 14;
	assert.equal(packet.readInt8(), 0); // NULL bitmap
	assert.equal(packet.readInt8(), 1); // New parameter types
	assert.equal(packet.readInt8(), types.JSON);
	assert.equal(packet.readInt8(), 0); // Parameter flags
	assert.deepEqual(JSON.parse(packet.readLengthCodedString('utf8')), value);
	assert.equal(packet.offset, packet.buffer.length);
}

// Exercise current handlers without depending on generated dist files or a live database.
function loadSource(relativePath, dependencies = {}) {
	const filename = path.resolve(__dirname, relativePath);
	const sourceModule = new Module(filename, module);
	sourceModule.filename = filename;
	sourceModule.paths = module.paths;
	const originalRequire = sourceModule.require.bind(sourceModule);
	sourceModule.require = name => dependencies[name] || originalRequire(name);
	sourceModule._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
	}).outputText, filename);
	return sourceModule.exports;
}

const functions = loadSource('../nodes/TiDBCloud/GenericFunctions.ts');
const { TiDBCloud } = loadSource('../nodes/TiDBCloud/TiDBCloud.node.ts', {
	'./GenericFunctions': functions,
});

async function main() {
	const originalConnect = mysql.createConnection;
	const originalRequest = urllib.request;
	const calls = [];
	const preparedCalls = [];
	let connectionOptions;
	const connection = {
		query: async (sql, values) => {
			calls.push({ sql, values });
			return [sql.includes('information_schema.tables') ? [{ table_name: 'users' }] : {}];
		},
		execute: async (sql, values) => {
			preparedCalls.push({ sql, values });
			return [[{ id: 7 }]];
		},
		end: async () => {},
	};
	const parameters = {
		project: { value: 'test-project' }, cluster: { value: 'test-cluster' },
		user: { value: 'test-user' }, password: 'test-password', database: 'test',
	};
	const context = overrides => ({
		getNodeParameter: (key, index, fallback) => {
			const value = ({ ...parameters, ...overrides })[key];
			return value === undefined ? fallback : typeof value === 'function' ? value(index) : value;
		},
		getCredentials: async () => ({ publicKey: 'test-public', privateKey: 'test-private' }),
		getNode: () => ({}),
		continueOnFail: () => false,
		helpers: {
			returnJsonArray: result => [{ json: result }],
			constructExecutionMetaData: items => items,
		},
		prepareOutputData: result => [result],
	});
	const execute = async (params, json = {}) => {
		calls.length = 0;
		preparedCalls.length = 0;
		await TiDBCloud.prototype.execute.call({
			...context(params), getInputData: () => Array.isArray(json) ? json.map(item => ({ json: item })) : [{ json }],
		});
		if (['insert', 'update', 'delete'].includes(params.operation)) {
			assert.equal(calls.length, 0, 'Row mutations must use prepared execution, not text formatting');
		}
		return preparedCalls[0] || calls[0];
	};
	try {
		mysql.createConnection = async options => {
			connectionOptions = options;
			return connection;
		};
		const requests = [];
		const events = [];
		let status = 200;
		urllib.request = async (url, options) => {
			requests.push([options.method, url]);
			if (status instanceof Error) throw status;
			return { status, data: { items: [], message: 'private response' } };
		};
		const create = async (overrides, full = false, provisioningProject) => {
			const [[item]] = await TiDBCloud.prototype.execute.call({
				...context({ operation: 'createServerlessCluster', clusterName: 'Ab-1', ...overrides }),
				getCredentials: async () => ({ publicKey: 'test-public', privateKey: 'test-private', provisioningProject }),
				getInputData: () => [{ json: {} }],
				logger: { info: (...args) => events.push(args) },
			});
			return full ? item.json : item.json.result;
		};
		const invalidNames = ['abc', '-abc', 'abc-', 'abcd\n', 'a'.repeat(65), 1234, ['abcd']];
		const invalidIds = ['..', 'a/b', 'a?b', '%2f', 2 ** 53, ['abc']];
		for (const clusterName of invalidNames) {
			assert.equal(await create({ clusterName }), 'Failure');
		}
		for (const value of invalidIds) {
			assert.equal(await create({ project: { value } }), 'Failure');
			await assert.rejects(functions.searchCluster.call({
				getCurrentNodeParameter: () => ({ value }),
			}), /Invalid project ID/);
			await assert.rejects(functions.searchUser.call(context({ cluster: { value } })), /Invalid cluster ID/);
			await assert.rejects(functions.getConnectionParameters.call(context({ project: { value } })), /Invalid project ID/);
		}
		assert.equal(requests.length, 0);
		assert.deepEqual(events.splice(0), Array(invalidNames.length + invalidIds.length).fill(['create_cluster validation_failed']));
		const project = { value: '9007199254740993' };
		for (const scope of [' none ', 'other', '   ']) {
			assert.equal(await create({ project, provisioningProject: project.value }, false, scope), 'Failure');
		}
		assert.equal(requests.length, 0);
		assert.deepEqual(events.splice(0), Array(3).fill(['create_cluster denied']));
		assert.equal(await create({ project }, false, ''), 'Success');
		assert.equal(requests.pop()[0], 'POST');
		assert.deepEqual(events.pop(), ['create_cluster accepted']);
		await functions.searchCluster.call({ ...context(), getCurrentNodeParameter: () => project });
		status = 403;
		assert.equal(await create({ project }), 'Failure');
		status = 200;
		assert.equal(await create({ project, clusterName: 'a'.repeat(64) }, false, ` ${project.value} `), 'Success');
		const url = 'https://api.tidbcloud.com/api/v1beta/projects/9007199254740993/clusters';
		assert.deepEqual(requests, [['GET', url + '?page=1&page_size=100'], ['POST', url], ['POST', url]]);
		assert.deepEqual(events.splice(0), [['create_cluster rejected'], ['create_cluster accepted']]);
		const timeout = Object.assign(new Error('private timeout'), { code: 'ETIMEDOUT' });
		for (const [response, outcome] of [[202, 'accepted'], [401, 'rejected'], [408, 'unknown'],
			[503, 'unknown'], [timeout, 'unknown']]) {
			status = response;
			requests.length = 0;
			assert.deepEqual(await create({ project }, true), {
				result: 'Failure',
				message: response === timeout ? timeout.message : JSON.stringify({ items: [], message: 'private response' }),
			});
			assert.deepEqual(requests, [['POST', url]]);
			assert.deepEqual(events.splice(0), [[`create_cluster ${outcome}`]]);
		}

		urllib.request = async () => ({
			status: 200,
			data: { status: { connection_strings: { standard: { host: 'localhost', port: 4000 } } } },
		});

		const sql = 'SELECT id FROM users WHERE email = ? AND active = ? AND deleted_at <=> ?';
		const payload = "x' OR 1=1 -- ";
		await execute({ operation: 'executeSQL', query: sql, queryParameters: JSON.stringify([payload, true, null]) });
		assert.deepEqual(preparedCalls, [{ sql, values: [payload, true, null] }]);
		assert.equal(calls.length, 0);

		await execute({
			operation: 'executeSQL', query: 'SELECT id FROM users WHERE id = ?',
			queryParameters: index => [index + 1],
			user: { mode: 'name', value: 'workflow_reader' },
		}, [{}, {}]);
		assert.equal(connectionOptions.user, 'workflow_reader');
		assert.deepEqual(preparedCalls, [
			{ sql: 'SELECT id FROM users WHERE id = ?', values: [1] },
			{ sql: 'SELECT id FROM users WHERE id = ?', values: [2] },
		]);
		assert.equal(calls.length, 0);

		for (const queryParameters of [undefined, '[]', []]) {
			assert.deepEqual(await execute({ operation: 'executeSQL', query: 'CREATE TABLE test (id INT)', queryParameters }), {
				sql: 'CREATE TABLE test (id INT)', values: undefined,
			});
			assert.equal(preparedCalls.length, 0);
		}
		for (const queryParameters of ['{}', 'null', '42', '"value"', {}, null]) {
			await assert.rejects(execute({ operation: 'executeSQL', query: sql, queryParameters }), /Query Parameters must be a JSON array/);
			assert.equal(calls.length + preparedCalls.length, 0);
		}
		await assert.rejects(execute({ operation: 'executeSQL', query: sql, queryParameters: '[invalid' }), SyntaxError);
		assert.equal(calls.length + preparedCalls.length, 0);

		for (const [input, expected] of [
			['order', '`order`'], ['a.b', '`a.b`'], ['some name', '`some name`'],
			['a`b', '`a``b`'], ['1=1 OR id', '`1=1 OR id`'],
		]) {
			assert.equal(functions.escapeIdentifier(input), expected);
		}
		for (const input of [undefined, null, '', ['id', 'name'], {}, 1]) {
			assert.throws(() => functions.escapeIdentifier(input), /non-empty string/);
		}

		assert.deepEqual(await execute({
			operation: 'delete', table: 'users` WHERE 1=1 -- ', deleteKey: '1=1 OR id',
		}), {
			sql: 'DELETE FROM `users`` WHERE 1=1 -- ` WHERE `1=1 OR id` IN (?);',
			values: [null],
		});

		assert.deepEqual(await execute({
			operation: 'delete', table: 'users', deleteKey: 'id',
		}, { id: '7 OR 1=1' }), {
			sql: 'DELETE FROM `users` WHERE `id` IN (?);', values: ['7 OR 1=1'],
		});

		const injectedName = { id: 5, is_admin: 1 };
		assert.deepEqual(await execute({
			operation: 'update', table: 'users', updateKey: 'id', columns: 'name',
		}, { id: 5, name: injectedName }), {
			sql: 'UPDATE `users` SET `id` = ?,`name` = ? WHERE `id` = ?;',
			values: [5, injectedName, 5],
		});
		assertJsonParameter(preparedCalls[0].values[1]);

		for (const key of [{ id: 1 }, [1, 2]]) {
			assert.deepEqual(await execute({
				operation: 'delete', table: 'users', deleteKey: 'id',
			}, { id: key }), {
				sql: 'DELETE FROM `users` WHERE `id` IN (?);', values: [key],
			});
			assertJsonParameter(preparedCalls[0].values[0]);
			assert.deepEqual(await execute({
				operation: 'update', table: 'users', updateKey: 'id', columns: 'name',
			}, { id: key, name: 'Alice' }), {
				sql: 'UPDATE `users` SET `id` = ?,`name` = ? WHERE `id` = ?;',
				values: [key, 'Alice', key],
			});
		}

		const tags = ['Alice', 'Bob'];
		assert.deepEqual(await execute({
			operation: 'insert', table: 'users', columns: 'name, tags', options: {},
		}, { name: injectedName, tags }), {
			sql: 'INSERT   INTO `users`(`name`,`tags`) VALUES (?,?);', values: [injectedName, tags],
		});
		preparedCalls[0].values.forEach(assertJsonParameter);

		assert.deepEqual(await execute({
			operation: 'delete', table: 'users', deleteKey: 'id',
		}, [{ id: 1 }, { id: 2 }]), {
			sql: 'DELETE FROM `users` WHERE `id` IN (?,?);', values: [1, 2],
		});
		assert.deepEqual(await execute({
			operation: 'insert', table: 'users', columns: 'name, active', options: {},
		}, [{ name: "O'Reilly", active: true }, { name: null, active: false }]), {
			sql: 'INSERT   INTO `users`(`name`,`active`) VALUES (?,?),(?,?);',
			values: ["O'Reilly", true, null, false],
		});
		await execute({
			operation: 'update', table: 'users', updateKey: 'id', columns: 'name',
		}, [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }]);
		assert.deepEqual(preparedCalls.map(call => call.values), [[1, 'Alice', 1], [2, 'Bob', 2]]);

		assert.deepEqual(await execute({
			operation: 'update', table: 'a.b', updateKey: '1=1 OR id', columns: 'name` = NULL -- ',
		}, { '1=1 OR id': 7, 'name` = NULL --': 'changed' }), {
			sql: 'UPDATE `a.b` SET `1=1 OR id` = ?,`name`` = NULL --` = ? WHERE `1=1 OR id` = ?;',
			values: [7, 'changed', 7],
		});

		assert.deepEqual(await execute({
			operation: 'update', table: 'users', updateKey: 'id', columns: 'id, name',
		}, { id: 7, name: "O'Reilly" }), {
			sql: 'UPDATE `users` SET `id` = ?,`name` = ? WHERE `id` = ?;',
			values: [7, "O'Reilly", 7],
		});

		for (const priority of [undefined, '', 'LOW_PRIORITY', 'HIGH_PRIORITY']) {
			assert.deepEqual(await execute({
				operation: 'insert', table: 'a.b', columns: 'select, a`b', options: { priority, ignore: true },
			}, { select: "O'Reilly", 'a`b': 'value' }), {
				sql: `INSERT ${priority || ''} IGNORE INTO \`a.b\`(\`select\`,\`a\`\`b\`) VALUES (?,?);`,
				values: ["O'Reilly", 'value'],
			});
		}
		for (const priority of ['LOW_PRIORITY IGNORE INTO other_table SELECT * FROM secret -- ', 1, {}]) {
			await assert.rejects(execute({
				operation: 'insert', table: 'users', columns: 'id', options: { priority },
			}, { id: 7 }), /Invalid INSERT priority/);
			assert.equal(calls.length, 0);
		}

		calls.length = 0;
		const database = "test' OR 1=1 -- ";
		const search = "x' UNION SELECT 'secret' -- ";
		const result = await functions.searchTables.call({
			...context(), getCurrentNodeParameter: () => database,
		}, search);
		assert.match(calls[0].sql, /WHERE table_schema = \?\s+and table_name like \?/);
		assert.deepEqual(calls[0].values, [database, `%${search}%`]);
		assert(!calls[0].sql.includes(database));
		assert(!calls[0].sql.includes(search));
		assert.deepEqual(result, { results: [{ name: 'users', value: 'users' }] });
		await functions.searchTables.call({
			...context(), getCurrentNodeParameter: () => 'test',
		});
		assert.deepEqual(calls[1].values, ['test', '%%']);
		console.log('SQL identifiers, prepared queries and row mutations, JSON binding, metadata search and INSERT priority regression tests passed');
	} finally {
		mysql.createConnection = originalConnect;
		urllib.request = originalRequest;
	}
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
