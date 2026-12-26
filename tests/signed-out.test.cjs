const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
global.window = new JSDOM('').window;
global.document = window.document;
const { createRoot } = require('react-dom/client');
const { act } = require('react-dom/test-utils');
delete global.window;
delete global.document;
const apollo = require('@apollo/client');

const locales = ['en', 'kr', 'uz'];
const words = Object.fromEntries(
	locales.map((locale) => [locale, JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8'))]),
);
const load = (file, mocks, window) => {
	const exported = {};
	new Function(
		'require',
		'exports',
		'window',
		ts.transpileModule(fs.readFileSync(file, 'utf8'), {
			compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
		}).outputText,
	)((name) => (name in mocks ? mocks[name] : require(name)), exported, window);
	return exported;
};
const token = (expires = 900) =>
	`x.${Buffer.from(
		JSON.stringify({ sub: 'traveler', sid: 'session', exp: Math.floor(Date.now() / 1000) + expires }),
	).toString('base64url')}.x`;
const member = { _id: 'traveler', memberNick: 'Traveler', memberType: 'USER' };
const h = React.createElement;

// Browser tabs with the real sign-in, sign-out and message code. Only the server, the router and MUI are replaced.
const browser = async (work, locale = 'en') => {
	const keys = [
		'window',
		'document',
		'navigator',
		'localStorage',
		'BroadcastChannel',
		'fetch',
		'IS_REACT_ACT_ENVIRONMENT',
	];
	const before = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
	const dom = new JSDOM('');
	dom.window.__APOLLO_CLIENT__ = true; // Otherwise Apollo Client keeps the process open for ten seconds to suggest its browser extension.
	const values = new Map();
	const channels = new Set();
	const roots = [];
	const server = { reply: () => [500, {}] };
	const sharedToken = token(); // Tabs of one browser have the same token.
	const define = (key, value) => Object.defineProperty(global, key, { configurable: true, writable: true, value });
	define('IS_REACT_ACT_ENVIRONMENT', true);
	define('window', dom.window);
	define('document', dom.window.document);
	define('navigator', { locks: { request: (_name, callback) => callback() } });
	define('localStorage', {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => values.set(key, value),
		removeItem: (key) => values.delete(key),
	});
	define(
		'BroadcastChannel',
		class {
			constructor() {
				channels.add(this);
			}
			postMessage(data) {
				for (const other of channels) if (other !== this) queueMicrotask(() => other.onmessage?.({ data }));
			}
		},
	);
	define('fetch', async (url) => {
		const [status, body] = server.reply(String(url));
		return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
	});
	const open = async (signedIn = true) => {
		const window = new EventTarget();
		const store = load('apollo/store.ts', {}, window);
		const tokens = load('libs/auth/token.ts', { '../../apollo/store': store }, window);
		const runtime = load('libs/auth/runtime.ts', { './token': tokens }, window);
		const shared = { '../libs/auth/token': tokens, '../libs/auth/runtime': runtime };
		const client = load('apollo/client.ts', shared, window);
		const auth = load(
			'libs/auth/index.ts',
			{
				'../../apollo/client': client,
				'../../apollo/store': store,
				'../../apollo/user/triplink': {},
				'./token': tokens,
				'./runtime': runtime,
				'./returnUrl': load('libs/auth/returnUrl.ts', {}, window),
			},
			window,
		);
		const uploads = load(
			'libs/uploads/index.ts',
			{
				'../auth/token': tokens,
				'../auth/runtime': runtime,
				'../triplink/errors': load('libs/triplink/errors.ts', {}, window),
			},
			window,
		);
		const session = load(
			'libs/components/triplink/Session.tsx',
			{
				'../../../apollo/store': store,
				'../../auth': { ...auth, restoreSession: async () => {} },
				'next-i18next': { useTranslation: () => ({ t: (key) => words[locale][key] ?? `missing: ${key}` }) },
				'next/router': { useRouter: () => ({ asPath: '/tour?page=2' }) },
				'next/link': {
					__esModule: true,
					default: ({ href, onClick, children }) =>
						h('a', { href: `${href.pathname}?${new URLSearchParams(href.query)}`, onClick }, children),
				},
				'@mui/material': {
					Alert: ({ children, onClose, closeText }) =>
						h('div', { role: 'alert' }, children, onClose && h('button', { onClick: onClose, title: closeText })),
					AlertTitle: ({ children }) => h('strong', null, children, ' '),
				},
			},
			window,
		);
		runtime.startAuthRuntime();
		if (signedIn) {
			tokens.setJwtToken(sharedToken);
			auth.hydrateMember(member);
		}
		const root = document.createElement('div');
		document.body.append(root);
		roots.push(createRoot(root));
		await act(async () =>
			roots.at(-1).render([h(session.SessionBootstrap, { key: 1 }), h(session.SignedOutNotice, { key: 2 })]),
		);
		return {
			...{ auth, client, root, runtime, store, tokens, uploads },
			get text() {
				return root.textContent;
			},
			click: (selector) =>
				act(async () => {
					root
						.querySelector(selector)
						.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
				}),
		};
	};
	// Lets every tab receive the sign-out.
	const when = (action) =>
		act(async () => {
			await action();
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
	try {
		await work({ open, server, when });
	} finally {
		await act(async () => roots.forEach((root) => root.unmount()));
		dom.window.close();
		for (const [key, descriptor] of Object.entries(before)) {
			if (descriptor) Object.defineProperty(global, key, descriptor);
			else delete global[key];
		}
	}
};
const texts = (locale) => {
	const t = (key) => words[locale][key];
	return {
		account: `${t('You were signed out.')} ${t('This account is not available.')}`,
		session: `${t('You were signed out.')} ${t('Your session is unavailable. Please sign in again.')} ${t('Login')}`,
	};
};
const refusedApi = (authCode, code) => [
	200,
	{ data: null, errors: [{ message: 'x', extensions: { code, authCode } }] },
];
const query = ({ client }) =>
	client.initializeApollo().query({ query: apollo.gql`query Protected { value }`, fetchPolicy: 'no-cache' });
const photo = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
const ways = [
	['a refused token renewal', (tab) => tab.runtime.refreshAccessToken(true), (code) => [401, { authCode: code }]],
	['a refused API request', query, (code) => refusedApi(code, 'UNAUTHENTICATED')],
	['a refused account request', (tab) => tab.runtime.sessionRequest('sessions'), (code) => [401, { authCode: code }]],
];
for (const [name, request, reply] of ways)
	test(`${name} tells the member in every tab why the website signed out`, async () => {
		for (const [code, reason] of [
			['ACCOUNT_UNAVAILABLE', 'account'],
			['SESSION_REVOKED', 'session'],
		])
			await browser(async ({ open, server, when }) => {
				const [first, second] = [await open(), await open()];
				server.reply = () => reply(code);
				await when(() => assert.rejects(request(first)));
				for (const tab of [first, second]) {
					assert.equal(tab.store.memberVar(), null);
					assert.equal(tab.text, texts('en')[reason]);
				}
			});
	});
test('an upload with an ended session shows the message', () =>
	browser(async ({ open, server, when }) => {
		const tab = await open();
		server.reply = () => refusedApi('SESSION_REVOKED', 'UNAUTHENTICATED');
		await when(() => assert.rejects(tab.uploads.uploadImages([photo], 'member')));
		assert.equal(tab.text, texts('en').session);
	}));
for (const locale of locales)
	test(`both messages are translated (${locale})`, () =>
		browser(async ({ open, when }) => {
			for (const reason of ['account', 'session']) {
				const tab = await open();
				await when(() => tab.runtime.clearAuthentication(reason));
				assert.equal(tab.text, texts(locale)[reason]);
				assert.doesNotMatch(tab.text, /missing|undefined/);
			}
		}, locale));
test('an own logout shows no message in any tab, also after an earlier message', () =>
	browser(async ({ open, server, when }) => {
		const [first, second] = [await open(), await open()];
		server.reply = () => [201, { success: true }];
		await when(() => first.auth.logOut());
		for (const tab of [first, second]) {
			assert.equal(tab.store.memberVar(), null);
			assert.equal(tab.text, '');
		}
		await when(() => second.runtime.clearAuthentication('account'));
		assert.equal(second.text, '', 'nobody was signed in anymore');
	}));
test('visitors see no message when there is no session to restore', () =>
	browser(async ({ open, server, when }) => {
		const visitor = await open(false);
		for (const code of ['UNAUTHORIZED', 'ACCOUNT_UNAVAILABLE']) {
			server.reply = () => [401, { authCode: code }];
			await when(() => assert.rejects(visitor.runtime.refreshAccessToken()));
			assert.equal(visitor.text, '');
		}
	}));
test('the message stays until it is closed, the login page is opened or somebody signs in', () =>
	browser(async ({ open, when }) => {
		const tab = await open();
		const signOut = async (reason) => {
			await when(() => {
				tab.tokens.setJwtToken(token());
				tab.auth.hydrateMember(member);
			});
			assert.equal(tab.text, '', 'signing in removes an earlier message');
			await when(() => tab.runtime.clearAuthentication(reason));
			assert.equal(tab.text, texts('en')[reason]);
		};
		await signOut('account');
		assert.equal(tab.root.querySelector('a'), null, 'signing in again would not help');
		await when(() => tab.auth.clearLocalSession());
		assert.equal(tab.text, texts('en').account, 'a second notice of the same sign-out changes nothing');
		assert.equal(tab.root.querySelector('button').title, 'Close');
		await tab.click('button');
		assert.equal(tab.text, '');
		await signOut('session');
		assert.equal(tab.root.querySelector('a').getAttribute('href'), '/account/join?referrer=%2Ftour%3Fpage%3D2');
		await tab.click('a');
		assert.equal(tab.text, '');
		await signOut('session');
		await signOut('account'); // Signs in while the message is still there.
	}));
test('the app shows the message on every page', () => {
	assert.match(fs.readFileSync('pages/_app.tsx', 'utf8'), /<SignedOutNotice \/>/);
});
