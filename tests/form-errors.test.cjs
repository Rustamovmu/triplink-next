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
const wrongImage = ['BAD_REQUEST', 'Please provide jpg, jpeg or png images!'];
const shortTitle = ['BAD_REQUEST', 'articleTitle must be longer than or equal to 3 characters'];
const imageText =
	'A selected file is not a real JPEG or PNG image, or its name has the wrong ending. Choose another file.';
const titleText = 'The title needs 3–50 characters. Spaces at the start and end do not count.';

async function environment(locale, work) {
	const keys = ['window', 'document', 'FormData', 'fetch', 'IS_REACT_ACT_ENVIRONMENT'];
	const saved = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
	const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
	Object.assign(global, { window: dom.window, document: dom.window.document, FormData: dom.window.FormData });
	global.IS_REACT_ACT_ENVIRONMENT = true;
	// jsdom has no layout, so this only records what would be scrolled into view.
	const scrolled = [];
	dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
		scrolled.push({ element: this, ...options });
	};
	const root = createRoot(document.getElementById('root'));
	const box = ({ children, component = 'div', onSubmit }) => React.createElement(component, { onSubmit }, children);
	const t = (key, options = {}) => dictionaries[locale][key] ?? options.defaultValue ?? key;
	const security = { hasPassword: true, identities: [], events: [], recoveryCodesRemaining: 0 };
	const state = { member: null, error: null, security, providers: [], list: [] };
	// Every request fails with state.error, or waits for state.pending when it is set.
	const fail = async () => {
		await state.pending;
		if (state.error) throw state.error;
		return {};
	};
	const Editor = ({ onChange, onReady, onError }) => {
		state.editorError = onError;
		React.useEffect(() => {
			onReady(true);
			onChange('A synthetic story');
		}, []);
		return null;
	};
	const shared = {
		react: React,
		'next-i18next': { useTranslation: () => ({ t, i18n: { language: locale } }) },
		'@mui/material': {
			...Object.fromEntries(
				['Avatar', 'Box', 'InputAdornment', 'MenuItem', 'Stack', 'Typography'].map((name) => [name, box]),
			),
			Alert: React.forwardRef(function Alert({ children, severity, action }, ref) {
				return React.createElement('div', { ref, role: 'alert', 'data-severity': severity }, children, action);
			}),
			Button: ({ children, component = 'button', onClick, disabled, type = 'button' }) =>
				React.createElement(component, { onClick, disabled, type }, children),
			CircularProgress: () => null,
			IconButton: () => null,
			TextField: ({ name, type, defaultValue }) => React.createElement('input', { name, type, defaultValue }),
			Card: box,
			CardContent: box,
		},
		'@apollo/client': {
			useReactiveVar: (name) => (name === 'member' ? state.member : 'authenticated'),
			useMutation: () => [fail],
			useApolloClient: () => ({}),
			useQuery: () => ({ data: { result: { list: state.list, metaCounter: [] } }, refetch: async () => {} }),
		},
		'../../../apollo/store': { memberVar: 'member', sessionVar: 'session' },
		'../../../apollo/user/triplink': {},
		'../../../apollo/admin/triplink': {},
		'../../types/triplink': load('libs/types/triplink/index.ts'),
		'../../uploads': { uploadImages: fail },
		'../../auth': { acceptAuth: fail, logIn: fail, signUp: fail, safeReturnUrl: () => '/' },
		'../../auth/runtime': {
			AuthRequestError: class extends Error {},
			sessionRequest: async (path) => {
				if (path !== 'security') return fail();
				if (!state.security) throw new Error('offline');
				return state.security;
			},
		},
		'../../auth/security': {
			...load('libs/auth/security.ts', { './runtime': {}, './returnUrl': {} }),
			availableProviders: async () => state.providers,
			startProvider: fail,
		},
		'../../triplink/errors': load('libs/triplink/errors.ts'),
		'../../triplink/BrowsingMemoryProvider': {},
		'./ArticleContent': {},
		'./articleFormat': { articleContentError: () => '' },
		'next/dynamic': { __esModule: true, default: () => Editor },
		'next/image': { __esModule: true, default: () => null },
		'next/link': { __esModule: true, default: () => null },
		'next/router': { useRouter: () => ({ query: {}, push: async () => {} }) },
		'@mui/icons-material': new Proxy({}, { get: () => () => null }),
		'./ActiveSessions': { ActiveSessions: () => null },
		'./ProviderButtons': { ProviderButtons: () => null, ProviderIcon: () => null },
		'./Tours': {},
		'./TourDetail': {},
	};
	shared['./Common'] = load('libs/components/triplink/Common.tsx', shared);
	const render = (Component, props = {}) => act(async () => root.render(React.createElement(Component, props)));
	const submit = async (values, error) => {
		state.error = apiError(...error);
		for (const [name, value] of Object.entries(values)) document.querySelector(`[name="${name}"]`).value = value;
		const form = document.querySelector(`[name="${Object.keys(values)[0]}"]`).closest('form');
		await send(form);
		const alerts = [...document.querySelectorAll('[role="alert"][data-severity="error"]')];
		return alerts.map((alert) => alert.textContent);
	};
	const button = (key) => [...document.querySelectorAll('button')].find((item) => item.textContent === t(key));
	const click = (key) => act(async () => button(key).click());
	const send = (form) =>
		act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
	const upload = (...files) =>
		act(async () => {
			const input = document.querySelector('input[type="file"]');
			if (files.length) Object.defineProperty(input, 'files', { configurable: true, value: files });
			input.dispatchEvent(new window.Event('change', { bubbles: true }));
		});
	try {
		await work({ shared, state, scrolled, render, submit, click, button, send, upload });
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
// The real upload helper. Only the API reply is replaced.
const realUploads = (reply) => {
	global.fetch = reply;
	return load('libs/uploads/index.ts', {
		'../auth/token': { getJwtToken: () => 'token', tokenIdentity: () => 'member' },
		'../auth/runtime': { ensureAccessToken: async () => 'token', clearAuthentication: () => {} },
		'../triplink/errors': load('libs/triplink/errors.ts'),
	});
};
const refused = (code, message) => async () => ({
	ok: true,
	json: async () => ({ data: null, errors: [{ message, extensions: { code } }] }),
});
const photoFile = () => new window.File(['not an image'], 'photo.jpg', { type: 'image/jpeg' });
const newText = (locale, key) => {
	const text = dictionaries[locale][key];
	assert.ok(text, `${locale} has no text for "${key}"`);
	if (locale === 'en') assert.equal(text, key);
	else assert.notEqual(text, key);
	return text;
};
for (const locale of locales) {
	test(`the photo buttons explain a rejected image (${locale})`, () =>
		environment(locale, async ({ shared, render, upload }) => {
			shared['../../uploads'] = realUploads(refused(...wrongImage));
			for (const [file, component, props] of [
				['libs/components/triplink/Members.tsx', 'ProfileForm', { member }],
				['libs/components/triplink/TourManagement.tsx', 'TourForm', { tour, onSaved: async () => {} }],
				['libs/components/triplink/Community.tsx', 'ArticleForm', { onSaved: async () => {} }],
			]) {
				await render(load(file, shared)[component], props);
				await upload(photoFile());
				assert.deepEqual(
					messages().map((message) => message.textContent),
					[newText(locale, imageText)],
					component,
				);
			}
		}));
	test(`the article form explains a wrong title (${locale})`, () =>
		environment(locale, async ({ shared, render, submit }) => {
			const { ArticleForm } = load('libs/components/triplink/Community.tsx', shared);
			await render(ArticleForm, { onSaved: async () => {} });
			for (const message of [
				shortTitle[1],
				'articleTitle must be shorter than or equal to 50 characters',
				'articleTitle must be longer than or equal to 3 and shorter than or equal to 50 characters',
			])
				assert.deepEqual(await submit({ title: 'ab   ' }, ['BAD_REQUEST', message]), [newText(locale, titleText)]);
		}));
}
test('a failed upload has the same texts as other requests, and a good upload still works', () =>
	environment('en', async () => {
		const failure = (reply) => realUploads(reply).uploadImages([photoFile()], 'member');
		const offline = 'Unable to reach the server. Please retry.';
		for (const [reply, text] of [
			[refused(...wrongImage), imageText],
			[refused('UNAUTHENTICATED', 'This session is no longer active.'), 'Please login again.'],
			[refused('FORBIDDEN', 'This account is not available!'), 'This account is not available.'],
			[refused('FORBIDDEN', 'Allowed only for members with specific roles!'), 'You do not have permission for this action.'],
			[refused('INTERNAL_SERVER_ERROR', 'Upload failed!'), 'Something went wrong!'],
			[async () => Promise.reject(new TypeError('Failed to fetch')), offline],
			[async () => ({ ok: false, json: async () => JSON.parse('<html>') }), offline],
			[async () => ({ ok: true, json: async () => ({ data: null }) }), 'Upload failed'],
		]) {
			await assert.rejects(failure(reply), { message: text });
			assert.ok(dictionaries.en[text], text);
		}
		const good = async () => ({ ok: true, json: async () => ({ data: { imagesUploader: ['uploads/member/a.jpg'] } }) });
		assert.deepEqual(await failure(good), ['uploads/member/a.jpg']);
	}));
test('a message below the article editor is translated and scrolled into view every time', () =>
	environment('kr', async ({ shared, state, scrolled, render, send }) => {
		const text = 'Write at least 3 characters of article text.';
		shared['./articleFormat'] = { articleContentError: () => text };
		const { ArticleForm } = load('libs/components/triplink/Community.tsx', shared);
		await render(ArticleForm, { onSaved: async () => {} });
		const shown = (key) => {
			assert.deepEqual(
				messages().map((message) => message.textContent),
				[dictionaries.kr[key]],
			);
			assertScrolled(scrolled, key);
		};
		for (let press = 0; press < 2; press++) {
			await send(document.querySelector('form'));
			shown(text);
		}
		await act(async () => state.editorError(imageText));
		shown(imageText);
		await act(async () => state.editorError('Server detail in English'));
		shown('Something went wrong!');
	}));
// What the API answers, and the text a member sees instead. The field checks are written by class-validator.
const seats = 'This departure does not have enough seats left or can no longer be booked.';
const departureGone = 'The booked departure was moved or removed, so this booking can only be rejected.';
const departureMoved = 'This departure was moved or removed. Check the current dates.';
const usernameText = 'Choose a username with 3–30 letters, numbers, underscores, periods or hyphens.';
const destinationsText = 'Use up to 20 destinations with up to 100 characters each.';
const itineraryText =
	'Each itinerary day needs a title with 2–120 characters and a description with 5–2,000 characters.';
const listText =
	'A list is too long. Use up to 20 lines for languages, transportation and meals, up to 50 for services, and up to 100 characters per line.';
const invalidText = 'Some details are missing or not valid. Check them and try again.';
const providerTaken =
	'This username or provider account is already in use. Try another username or sign in again.';
const apiTexts = [
	['BAD_REQUEST', seats, seats],
	['BAD_REQUEST', 'Not Allowed Request!', 'This action is not available right now. Refresh the page and try again.'],
	['BAD_REQUEST', 'memberEmail must be an email', 'Enter a full email address, such as name@example.com.'],
	[
		'BAD_REQUEST',
		'memberFullname must be longer than or equal to 2 characters',
		'The full name needs 2–100 characters. Spaces at the start and end do not count.',
	],
	['BAD_REQUEST', 'memberNick must be longer than or equal to 1 characters', usernameText],
	['BAD_REQUEST', 'memberNick should not be empty', usernameText],
	['BAD_REQUEST', 'memberFavoriteDestinations must contain no more than 20 elements', destinationsText],
	[
		'BAD_REQUEST',
		'each value in memberFavoriteDestinations must be shorter than or equal to 100 characters',
		destinationsText,
	],
	['BAD_REQUEST', 'tourItinerary.0.title must be longer than or equal to 2 characters', itineraryText],
	['BAD_REQUEST', 'tourItinerary.12.description must be longer than or equal to 5 characters', itineraryText],
	...['Languages', 'Transportation', 'Meals', 'IncludedServices', 'ExcludedServices'].flatMap((list) => [
		['BAD_REQUEST', `tour${list} must contain no more than 20 elements`, listText],
		['BAD_REQUEST', `each value in tour${list} must be shorter than or equal to 100 characters`, listText],
	]),
	['BAD_REQUEST', departureGone, departureGone],
	['NOT_FOUND', departureMoved, departureMoved],
	['NOT_FOUND', 'No data found!', 'This record is unavailable.'],
	['BAD_REQUEST', 'Bad Request', invalidText],
	['BAD_REQUEST', 'tourPrice must not be less than 0', invalidText],
	['BAD_REQUEST', 'each value in someNewField must be a string', invalidText],
	['BAD_REQUEST', 'property someNewField should not exist', invalidText],
	['FORBIDDEN', 'This account is not available!', 'This account is not available.'],
	[
		'FORBIDDEN',
		'Published tours cannot be edited. Only their status can be changed.',
		'This tour is published, so it can no longer be edited.',
	],
	[
		'CONFLICT',
		'This tour has changed. Check the current version and try again.',
		'This tour has changed since you opened it. Check the current version before you publish it.',
	],
	...[
		'Cannot complete a tour before all departures have ended.',
		'Cannot complete a tour with unsettled bookings.',
		'The role or status of this member has changed. Check the current values and save again.',
	].map((message) => ['CONFLICT', message, message]),
	[
		'CONFLICT',
		'This entry has changed. Load the current version and try again.',
		'This entry has changed since you opened it. Copy your text, close this window and open the entry again.',
	],
];
test('every known API text has a clear text in all languages', () => {
	const { errorMessage } = load('libs/triplink/errors.ts');
	for (const [code, message, text] of apiTexts) {
		assert.equal(errorMessage(apiError(code, message)), text, message);
		for (const locale of locales) newText(locale, text);
	}
	// The account pages get the same texts without a GraphQL error around them.
	assert.equal(errorMessage(new Error('email must be an email')), apiTexts[2][2]);
	assert.equal(errorMessage(new Error('This account is not available!')), 'This account is not available.');
	for (const locale of locales) newText(locale, providerTaken);
});
test('texts written by the forms themselves are not replaced', () => {
	const { errorMessage } = load('libs/triplink/errors.ts');
	for (const text of [
		'Search must be 150 characters or fewer.',
		'Both passwords must have at least eight characters.',
		'Itinerary days must be unique and within tour duration, with a title and description.',
		'Title needs 5 characters and description needs 20 characters.',
	])
		assert.equal(errorMessage(new Error(text)), text);
});
for (const locale of locales)
	test(`the account forms explain an incomplete email and a taken provider username (${locale})`, () =>
		environment(locale, async ({ shared, state, render, submit, send }) => {
			const shown = () => messages().map((message) => message.textContent);
			const { default: Join } = load('libs/components/triplink/Join.tsx', shared);
			await render(Join);
			await act(async () => [...document.querySelectorAll('.triplink-join__switch button')][1]?.click());
			state.error = apiError('BAD_REQUEST', 'memberEmail must be an email');
			await act(async () => {
				for (const [name, value] of [
					['nick', 'traveler'],
					['password', passwords.newPassword],
					['confirmPassword', passwords.newPassword],
				])
					document.querySelector(`[name="${name}"]`).value = value;
			});
			await send(document.querySelector('form'));
			assert.deepEqual(shown(), [newText(locale, apiTexts[2][2])]);

			state.member = member;
			state.security = { ...state.security, emailDeliveryAvailable: true };
			const { SecuritySettings } = load('libs/components/triplink/SecuritySettings.tsx', shared);
			await render(SecuritySettings);
			state.error = new Error('email must be an email');
			await send(document.querySelector('[name="email"]').closest('form'));
			assert.deepEqual(shown(), [newText(locale, apiTexts[2][2])]);
			state.error = new ApolloError({ networkError: new TypeError('Failed to fetch') });
			await send(document.querySelector('[name="email"]').closest('form'));
			assert.deepEqual(shown(), [dictionaries[locale]['Unable to reach the server. Please retry.']]);

			shared['../../auth/security'] = {
				...shared['../../auth/security'],
				publicAuthRequest: async (_path, body) => {
					if (body) throw new Error(providerTaken);
					return { suggestedName: 'Traveler' };
				},
			};
			const { SocialOnboarding } = load('libs/components/triplink/SocialAccount.tsx', shared);
			await render(SocialOnboarding);
			document.querySelector('[name="username"]').value = 'traveler';
			await send(document.querySelector('form'));
			assert.deepEqual(shown(), [newText(locale, providerTaken)]);
		}));
test('an ended session and other conflicts keep their own guidance', () => {
	const { errorMessage } = load('libs/triplink/errors.ts');
	const ended = apiError('UNAUTHENTICATED', 'You are not authenticated, please login first!');
	assert.equal(errorMessage(ended), 'Please login again.');
	assert.equal(errorMessage(apiError('CONFLICT', 'Update failed!')), 'This record changed. Refresh and try again.');
});

const messages = () => [
	...document.querySelectorAll('[role="alert"]:is([data-severity="error"], [data-severity="success"])'),
];
// The page was moved once, just far enough to show the message. Elements are compared with ===, because printing one
// after a failed deepEqual takes minutes.
const assertScrolled = (scrolled, label = '') => {
	assert.equal(scrolled.length, 1, `${label}: scrolled once`);
	const { element, ...options } = scrolled.pop();
	assert.ok(element === messages()[0], `${label}: scrolled to the message`);
	assert.deepEqual(options, { block: 'nearest' }, label);
};
// The only message on the page is directly before the given element, and it was scrolled into view.
const assertBefore = (scrolled, element, severity = 'error', label = '') => {
	assert.equal(messages().length, 1, `${label}: one message`);
	assert.equal(messages()[0].dataset.severity, severity, label);
	assert.ok(element.previousElementSibling?.contains(messages()[0]), `${label}: the message is not beside the button`);
	assertScrolled(scrolled, label);
};
const failure = apiError(...samePassword);
const tour = {
	_id: 'one',
	tourTitle: 'A synthetic tour',
	tourDescription: 'A synthetic description of a tour.',
	tourPrice: 1,
	tourDiscountPrice: null,
	...Object.fromEntries(
		['Images', 'AvailableDates', 'Languages', 'Transportation', 'Meals', 'Itinerary', 'IncludedServices']
			.concat('ExcludedServices')
			.map((name) => [`tour${name}`, []]),
	),
};

test('sign-in and sign-up show their message above the button that was pressed', () =>
	environment('en', async ({ shared, scrolled, render, submit, click }) => {
		const { default: Join } = load('libs/components/triplink/Join.tsx', shared);
		await render(Join);
		const values = { nick: 'traveler', password: passwords.newPassword };
		const pressed = () => document.querySelector('button[type="submit"]');
		await submit(values, wrongSignIn);
		assertBefore(scrolled, pressed(), 'error', 'sign-in');
		await click('Register');
		await submit({ ...values, confirmPassword: values.password }, takenAccount);
		assertBefore(scrolled, pressed(), 'error', 'sign-up');
	}));
for (const [name, file, component, props] of [
	['profile', 'libs/components/triplink/Members.tsx', 'ProfileForm', { member }],
	['tour', 'libs/components/triplink/TourManagement.tsx', 'TourForm', { tour, onSaved: async () => {} }],
	['article', 'libs/components/triplink/Community.tsx', 'ArticleForm', { onSaved: async () => {} }],
])
	test(`the ${name} form shows save and upload messages beside their own buttons`, () =>
		environment('en', async ({ shared, state, scrolled, render, send, upload }) => {
			const { [component]: Form } = load(file, shared);
			const save = () => document.querySelector('button[type="submit"]');
			// The profile and tour buttons are alone in a bar at the end of the form.
			const saveBar = () => (save().parentElement === document.querySelector('form') ? save() : save().parentElement);
			const uploadButton = () => document.querySelector('input[type="file"]').closest('label');
			await render(Form, props);
			state.error = failure;
			await send(document.querySelector('form'));
			assertBefore(scrolled, saveBar(), 'error', 'save');

			await render(Form, { ...props, key: 'fresh' });
			await upload();
			assertBefore(scrolled, uploadButton(), 'error', 'upload');

			// Neither can start while the other is running.
			state.error = null;
			for (const start of [upload, () => send(document.querySelector('form'))]) {
				let release;
				state.pending = new Promise((resolve) => (release = resolve));
				await start();
				assert.equal(save().disabled, true);
				assert.equal(uploadButton().hasAttribute('disabled'), true);
				await act(async () => release());
				assert.equal(save().disabled, false);
				assert.equal(uploadButton().hasAttribute('disabled'), false);
			}
		}));
test('each security action shows its message in its own section', () =>
	environment('en', async ({ shared, state, scrolled, render, click, button, send }) => {
		state.member = member;
		state.providers = ['GOOGLE', 'TELEGRAM'];
		state.security = { ...state.security, emailDeliveryAvailable: true, identities: [{ provider: 'GOOGLE' }] };
		const { SecuritySettings } = load('libs/components/triplink/SecuritySettings.tsx', shared);
		await render(SecuritySettings);
		const field = (name) => document.querySelector(`[name="${name}"]`);
		const submitButton = (name) => field(name).closest('form').querySelector('button[type="submit"]');
		const password = () => {
			for (const name of ['currentPassword', 'newPassword', 'confirmPassword'])
				field(name).value = passwords.newPassword;
			return send(field('newPassword').closest('form'));
		};
		await click('Disconnect {{provider}}');
		const actions = [
			['connect', () => click('Connect {{provider}}'), () => button('Connect {{provider}}').closest('li')],
			[
				'disconnect',
				() => click('Confirm disconnect'),
				() => button('Confirm disconnect')?.closest('[role="alert"]') ?? document.querySelector('ul + *'),
			],
			['identity', () => send(field('reauthPassword').closest('form')), () => submitButton('reauthPassword')],
			['password', password, () => submitButton('newPassword')],
			['email', () => send(field('email').closest('form')), () => submitButton('email')],
			['codes', () => click('Generate new recovery codes'), () => button('Generate new recovery codes')],
			['others', () => click('Log out all other devices'), () => button('Log out all other devices')],
		];
		state.error = failure;
		for (const [label, run, element] of actions) {
			await run();
			assertBefore(scrolled, element(), 'error', label);
		}
		state.error = null;
		for (const [label, run, element] of actions.filter(([name]) => ['identity', 'email', 'others'].includes(name))) {
			await run();
			assertBefore(scrolled, element(), 'success', label);
		}
	}));
test('a failed load of the security page is shown at the top until it works', () =>
	environment('en', async ({ shared, state, render, click }) => {
		state.member = member;
		const { security } = state;
		state.security = null;
		const { SecuritySettings } = load('libs/components/triplink/SecuritySettings.tsx', shared);
		await render(SecuritySettings);
		assert.equal(document.querySelector('.triplink-security').firstElementChild, messages()[0]);
		assert.match(messages()[0].textContent, /Unable to load account security/);
		state.security = security;
		await click('Retry');
		assert.equal(messages().length, 0);
	}));
test('a follower list moves the page to its message, like the forms', () =>
	environment('en', async ({ shared, state, scrolled, render, click }) => {
		state.member = { ...member, memberType: 'USER' };
		state.error = failure;
		state.list = [{ _id: 'row', isFollowing: false, memberData: { ...member, _id: 'two', memberType: 'AGENT' } }];
		const { Follows } = load('libs/components/triplink/Members.tsx', shared);
		await render(Follows, { memberId: 'one' });
		await click('Follow');
		assert.equal(messages().length, 1);
		assertScrolled(scrolled, 'follow');
	}));
