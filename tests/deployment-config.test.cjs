const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function config(env) {
	const sandbox = { process: { env }, URL, module: { exports: {} }, require: () => ({ i18n: {} }) };
	vm.runInNewContext(fs.readFileSync('next.config.js', 'utf8'), sandbox);
	return sandbox.module.exports;
}
test('production refuses absent, HTTP, loopback and internal browser API origins', () => {
	for (const url of [
		'',
		'http://triplink.example',
		'https://localhost',
		'https://127.0.0.1',
		'https://triplink-api',
		'https://0.0.0.0',
	])
		assert.throws(() => config({ NODE_ENV: 'production', REACT_APP_API_URL: url }), /REACT_APP_API_URL/);
});
test('HTTP GraphQL and stale host/port/path WebSocket settings cannot accompany an HTTPS API', () => {
	const base = { NODE_ENV: 'production', REACT_APP_API_URL: 'https://triplink.example' };
	for (const override of [
		{ REACT_APP_API_GRAPHQL_URL: 'http://triplink.example/graphql' },
		{ REACT_APP_API_GRAPHQL_URL: 'https://triplink.example:4001/graphql' },
		{ REACT_APP_API_GRAPHQL_URL: 'https://triplink.example/api/graphql' },
		{ REACT_APP_API_WS: 'ws://triplink.example/chat' },
		{ REACT_APP_API_WS: 'wss://localhost/chat' },
		{ REACT_APP_API_WS: 'wss://triplink.example/chat?token=forbidden' },
	])
		assert.throws(() => config({ ...base, ...override }), /REACT_APP_API_/);
});
test('public URLs derive consistently and local production preview requires an explicit restricted opt-in', () => {
	const deployed = config({ NODE_ENV: 'production', REACT_APP_API_URL: 'https://triplink.example/' });
	assert.equal(deployed.env.REACT_APP_API_URL, 'https://triplink.example');
	assert.equal(deployed.env.REACT_APP_API_GRAPHQL_URL, 'https://triplink.example/graphql');
	assert.equal(deployed.env.REACT_APP_API_WS, 'wss://triplink.example/chat');
	const local = config({
		NODE_ENV: 'production',
		TRIPLINK_LOCAL_PREVIEW: 'true',
		REACT_APP_API_URL: 'http://localhost:4001',
	});
	assert.equal(local.env.REACT_APP_API_GRAPHQL_URL, 'http://localhost:4001/graphql');
	assert.throws(
		() =>
			config({ NODE_ENV: 'production', TRIPLINK_LOCAL_PREVIEW: 'true', REACT_APP_API_URL: 'http://triplink.example' }),
		/restricted/,
	);
	assert.equal(config({ NODE_ENV: 'development' }).env.REACT_APP_API_WS, 'ws://localhost:3007/chat');
});
test('public URLs never accept embedded credentials, query strings or unsupported base paths', () => {
	for (const url of [
		'https://name:secret@triplink.example',
		'https://triplink.example?key=value',
		'https://triplink.example/api',
		'https://triplink.example/#fragment',
	])
		assert.throws(() => config({ NODE_ENV: 'production', REACT_APP_API_URL: url }), /REACT_APP_API_URL/);
});
