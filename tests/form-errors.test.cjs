const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
const { createRoot } = require('react-dom/client');
const { act } = require('react-dom/test-utils');
const { ApolloError } = require('@apollo/client');

// Real forms, error mapping and translations. Only the API and the MUI components are replaced.
const load = (file, mocks = {}) => {
	const exported = {};
	new Function(
		'require',
		'exports',
		ts.transpileModule(fs.readFileSync(file, 'utf8'), {
			compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
		}).outputText,
	)((name) => (name in mocks ? mocks[name] : require(name)), exported);
	return exported;
};
const locales = ['en', 'kr', 'uz'];
const dictionaries = Object.fromEntries(
	locales.map((locale) => [locale, JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8'))]),
);
const apiError = (code, message) => new ApolloError({ graphQLErrors: [{ message, extensions: { code } }] });
const wrongCurrentPassword = ['BAD_REQUEST', 'Current password is incorrect!'];
const samePassword = ['BAD_REQUEST', 'New password must differ from the current password!'];
const commonPassword = [
	'BAD_REQUEST',
	'Use a stronger password with 12–1024 characters. Spaces and passphrases are welcome.',
];
const wrongSignIn = ['UNAUTHENTICATED', 'Invalid nickname or password!'];
const takenAccount = ['CONFLICT', 'Nickname, email, or phone is already in use!'];

async function environment(locale, work) {
	const keys = ['window', 'document', 'FormData', 'IS_REACT_ACT_ENVIRONMENT'];
	const saved = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
	const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
	Object.assign(global, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData });
	global.IS_REACT_ACT_ENVIRONMENT = true;
	const root = createRoot(document.getElementById('root'));
	const box = ({ children, component = 'div', onSubmit }) => React.createElement(component, { onSubmit }, children);
	const t = (key, options = {}) => dictionaries[locale][key] ?? options.defaultValue ?? key;
	const state = { member: null, error: null };
	const fail = async () => {
		throw state.error;
	};
	const shared = {
		react: React,
		'next-i18next': { useTranslation: () => ({ t, i18n: { language: locale } }) },
		'@mui/material': {
			...Object.fromEntries(['Avatar', 'InputAdornment', 'Stack'].map((name) => [name, box])),
			Alert: ({ children, severity }) =>
				React.createElement('div', { role: 'alert', 'data-severity': severity }, children),
			Button: ({ children, component = 'button', onClick, disabled, type = 'button' }) =>
				React.createElement(component, { onClick, disabled, type }, children),
			CircularProgress: () => null,
			IconButton: () => null,
			TextField: ({ name, type, defaultValue }) => React.createElement('input', { name, type, defaultValue }),
		},
		'@apollo/client': {
			useReactiveVar: (name) => (name === 'member' ? state.member : 'authenticated'),
			useMutation: () => [fail],
		},
		'../../../apollo/store': { memberVar: 'member', sessionVar: 'session' },
		'../../../apollo/user/triplink': {},
		'../../types/triplink': {},
		'../../uploads': {},
		'../../auth': { acceptAuth: fail, logIn: fail, signUp: fail, safeReturnUrl: () => '/' },
		'../../auth/runtime': {
			AuthRequestError: class extends Error {},
			sessionRequest: async () => ({ hasPassword: true, identities: [], events: [], recoveryCodesRemaining: 0 }),
		},
		'../../auth/security': {
			...load('libs/auth/security.ts', { './runtime': {}, './returnUrl': {} }),
			availableProviders: async () => [],
		},
		'../../triplink/errors': load('libs/triplink/errors.ts'),
		'next/image': { __esModule: true, default: () => null },
		'next/link': { __esModule: true, default: () => null },
		'next/router': { useRouter: () => ({ query: {}, push: async () => {} }) },
		'@mui/icons-material': new Proxy({}, { get: () => () => null }),
		'./ActiveSessions': { ActiveSessions: () => null },
		'./ProviderButtons': { ProviderButtons: () => null, ProviderIcon: () => null },
		'./Tours': {},
	};
	shared['./Common'] = load('libs/components/triplink/Common.tsx', shared);
	const render = (Component, props = {}) => act(async () => root.render(React.createElement(Component, props)));
	const submit = async (values, error) => {
		state.error = apiError(...error);
		for (const [name, value] of Object.entries(values)) document.querySelector(`[name="${name}"]`).value = value;
		const form = document.querySelector(`[name="${Object.keys(values)[0]}"]`).closest('form');
		await act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
		const alerts = [...document.querySelectorAll('[role="alert"][data-severity="error"]')];
		return alerts.map((alert) => alert.textContent);
	};
	const click = (key) =>
		act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent === t(key)).click());
	try {
		await work({ shared, state, render, submit, click });
	} finally {
		await act(async () => root.unmount());
		dom.window.close();
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(global, key, descriptor);
			else delete global[key];
		}
	}
}
const member = {
	_id: 'one',
	memberNick: 'traveler',
	memberImage: '',
	memberFavoriteDestinations: [],
	updatedAt: '2026-12-23T00:00:00.000Z',
};
const passwords = { currentPassword: 'some password', newPassword: 'A synthetic long passphrase' };
// The English text is the API message, and every translation is different from it.
const expected = (locale, [, message]) => {
	const text = dictionaries[locale][message];
	assert.ok(text, `${locale} has no text for "${message}"`);
	if (locale === 'en') assert.equal(text, message);
	else assert.notEqual(text, message);
	return [text];
};

for (const locale of locales) {
	test(`the profile form names the password or username problem (${locale})`, () =>
		environment(locale, async ({ shared, render, submit }) => {
			const { ProfileForm } = load('libs/components/triplink/Members.tsx', shared);
			await render(ProfileForm, { member });
			for (const error of [wrongCurrentPassword, samePassword, commonPassword])
				assert.deepEqual(await submit(passwords, error), expected(locale, error));
			assert.deepEqual(await submit({ memberNick: 'taken' }, takenAccount), expected(locale, takenAccount));
		}));
	test(`the security page names the password problem (${locale})`, () =>
		environment(locale, async ({ shared, state, render, submit }) => {
			state.member = member;
			const { SecuritySettings } = load('libs/components/triplink/SecuritySettings.tsx', shared);
			await render(SecuritySettings);
			const values = { ...passwords, confirmPassword: passwords.newPassword };
			for (const error of [wrongCurrentPassword, samePassword, commonPassword])
				assert.deepEqual(await submit(values, error), expected(locale, error));
		}));
	test(`the sign-in page names a wrong sign-in and a taken account (${locale})`, () =>
		environment(locale, async ({ shared, render, submit, click }) => {
			const { default: Join } = load('libs/components/triplink/Join.tsx', shared);
			await render(Join);
			const values = { nick: 'traveler', password: passwords.newPassword };
			assert.deepEqual(await submit(values, wrongSignIn), expected(locale, wrongSignIn));
			await click('Register');
			const signup = { ...values, confirmPassword: values.password };
			for (const error of [takenAccount, commonPassword])
				assert.deepEqual(await submit(signup, error), expected(locale, error));
		}));
}
test('an ended session and other conflicts keep their own guidance', () => {
	const { errorMessage } = load('libs/triplink/errors.ts');
	const ended = apiError('UNAUTHENTICATED', 'You are not authenticated, please login first!');
	assert.equal(errorMessage(ended), 'Please login again.');
	assert.equal(errorMessage(apiError('CONFLICT', 'Update failed!')), 'This record changed. Refresh and try again.');
});
