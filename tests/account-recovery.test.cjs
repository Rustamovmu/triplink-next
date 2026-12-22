const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const { act } = require('react-dom/test-utils');
const TOKEN = 'A'.repeat(43);
const load = (file, mocks) => {
	const exported = {};
	new Function(
		'require',
		'exports',
		'React',
		ts.transpileModule(fs.readFileSync(file, 'utf8'), {
			compilerOptions: { module: 1, jsx: 2, esModuleInterop: true },
		}).outputText,
	)((name) => (name in mocks ? mocks[name] : require(name)), exported, React);
	return exported;
};
const h = React.createElement;
const box = ({ children, component = 'div', onSubmit, id }) => h(component, { onSubmit, id }, children);
const useTranslation = () => ({ t: (key) => key, i18n: { language: 'en' } });
async function browser(work) {
	const keys = ['window', 'document', 'FormData', 'IS_REACT_ACT_ENVIRONMENT'];
	const saved = keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]);
	const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/account/recovery' });
	Object.assign(global, {
		window: dom.window,
		document: dom.window.document,
		FormData: dom.window.FormData,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	const root = createRoot(document.getElementById('root'));
	try {
		await work((element) => act(async () => root.render(element)));
	} finally {
		await act(async () => root.unmount());
		dom.window.close();
		for (const [key, descriptor] of saved) {
			if (descriptor) Object.defineProperty(global, key, descriptor);
			else delete global[key];
		}
	}
}
function recovery(session, request) {
	const runs = [];
	const { default: AccountRecovery } = load('libs/components/triplink/AccountRecovery.tsx', {
		'next-i18next': { useTranslation },
		'next/link': { __esModule: true, default: ({ href, children }) => h('a', { href }, children) },
		'@apollo/client': { useReactiveVar: (variable) => variable() },
		'../../../apollo/store': { sessionVar: () => session.status },
		'@mui/material': {
			Alert: ({ children }) => h('div', { role: 'alert' }, children),
			Button: ({ children, onClick, disabled, type }) => h('button', { onClick, disabled, type }, children),
			Stack: box,
			TextField: ({ name, type }) => h('input', { name, type }),
		},
		'../../auth/security': { publicAuthRequest: request, validNewPassword: () => true },
		'../../auth/runtime': { clearAuthentication: () => undefined },
		'./Common': {
			useAction: () => ({
				busy: false,
				feedback: null,
				run: async (action, success = 'Saved') => {
					await action();
					runs.push(success);
				},
			}),
		},
	});
	return { AccountRecovery, runs };
}
test('the page is not rebuilt when the shared layout switches between desktop and mobile', async () =>
	browser(async (render) => {
		let device = 'desktop',
			mounts = 0;
		const empty = { __esModule: true, default: () => null };
		const { default: withLayoutBasic } = load('libs/components/layout/LayoutBasic.tsx', {
			'next/router': { useRouter: () => ({ pathname: '/member' }) },
			'../../hooks/useDeviceDetect': { __esModule: true, default: () => device },
			'next/head': empty,
			'../Top': empty,
			'../Footer': empty,
			'../ChatTools': empty,
			'@mui/material': { Stack: box },
			'next-i18next': { useTranslation },
			'swiper/css': {},
			'swiper/css/pagination': {},
			'swiper/css/navigation': {},
		});
		const Layout = withLayoutBasic(() => {
			React.useEffect(() => void mounts++, []);
			return h('input', { name: 'draft' });
		});
		await render(h(Layout));
		assert.ok(document.getElementById('pc-wrap'));
		assert.match(document.body.textContent, /Member Page/);
		document.querySelector('input').value = 'typed text';
		device = 'mobile';
		await render(h(Layout, { changed: true }));
		assert.ok(document.getElementById('mobile-wrap'));
		assert.equal(document.getElementById('pc-wrap'), null);
		assert.doesNotMatch(document.body.textContent, /Member Page/, 'the desktop banner stays desktop-only');
		assert.equal(document.querySelector('input').value, 'typed text');
		assert.equal(mounts, 1);
	}));
test('emailed tokens leave the address before Next.js starts; other addresses are untouched', () => {
	const pass = ({ children }) => h(React.Fragment, null, children);
	const { default: Document } = load('pages/_document.tsx', {
		'next/document': { Html: pass, Head: pass, Main: () => null, NextScript: () => null },
	});
	const page = new JSDOM(renderToStaticMarkup(h(Document, { __NEXT_DATA__: { locale: 'en' } })));
	const script = [...page.window.document.querySelectorAll('script')].map((element) => element.textContent).join(';');
	const open = (path) => {
		const { window } = new JSDOM('', { url: 'http://localhost' + path, runScripts: 'outside-only' });
		window.eval(script);
		return [window.location.href.replace('http://localhost', ''), window.__recoveryLink];
	};
	for (const path of ['/account/recovery', '/kr/account/recovery', '/uz/account/recovery', '/account/recovery?a=1'])
		for (const kind of ['reset', 'verify'])
			assert.deepEqual(open(`${path}#${kind}=${TOKEN}`), [path, `${kind}=${TOKEN}`]);
	for (const path of [
		'/account/recovery',
		'/account/recovery#top',
		`/tour#reset=${TOKEN}`,
		'/community/detail?id=1#story',
	])
		assert.deepEqual(open(path), [path, undefined]);
});
test('an emailed link opens its own form, is forgotten by the window and waits for the session check', async () =>
	browser(async (render) => {
		const session = { status: 'loading' },
			requests = [];
		const { AccountRecovery, runs } = recovery(session, async (...args) => {
			requests.push(args);
			return { message: 'sent' };
		});
		window.__recoveryLink = `verify=${TOKEN}`;
		await render(h(AccountRecovery));
		const button = () => document.querySelector('button');
		assert.equal('__recoveryLink' in window, false);
		assert.equal(button().textContent, 'Verify email');
		assert.equal(button().disabled, true);
		session.status = 'anonymous';
		await render(h(AccountRecovery, { changed: true }));
		assert.equal(button().disabled, false);
		await act(async () => button().click());
		assert.deepEqual(requests, [['email/verification/confirm', { token: TOKEN }]]);
		assert.deepEqual(runs, [null], 'no extra "Saved" message');
		assert.match(document.body.textContent, /Your recovery email has been verified/);
	}));
test('reset links submit their token, and the plain page still offers a reset email', async () => {
	for (const link of [`reset=${TOKEN}`, undefined])
		await browser(async (render) => {
			const requests = [];
			const { AccountRecovery, runs } = recovery({ status: 'anonymous' }, async (...args) => {
				requests.push(args);
				return { message: 'sent' };
			});
			if (link) window.__recoveryLink = link;
			await render(h(AccountRecovery));
			for (const input of document.querySelectorAll('input')) input.value = 'a long new passphrase';
			await act(async () =>
				document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })),
			);
			assert.deepEqual(requests, [
				link
					? ['password/reset', { password: 'a long new passphrase', token: TOKEN }]
					: ['password/forgot', { identifier: 'a long new passphrase' }],
			]);
			assert.deepEqual(runs, [null]);
		});
});
test('recovery messages from the API have their own text in each language', () => {
	for (const locale of ['en', 'kr', 'uz']) {
		const messages = JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8'));
		for (const key of [
			'This request has expired. Please try again.',
			'Request a new verification email to continue.',
			'This verification request is no longer valid.',
			'This recovery request has expired. Please try again.',
			'This email cannot be used for this account.',
			'Unable to send the verification email. Check the address and try again later.',
			'Too many authentication requests. Please try again later.',
		]) {
			assert.ok(messages[key], `${locale}: ${key}`);
			if (locale !== 'en') assert.notEqual(messages[key], key);
		}
	}
});
