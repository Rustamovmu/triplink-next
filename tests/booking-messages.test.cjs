const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
// React only listens to typing in text fields when it is loaded in a browser.
global.window = new JSDOM('').window;
global.document = window.document;
const { createRoot } = require('react-dom/client');
delete global.window;
delete global.document;
const apollo = require('@apollo/client');

// Real components, error texts and Apollo Client with normal timing, because a reload can remove a card and its message.
// Only the API and the MUI components are replaced.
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
const day = (days) => new Date(Date.now() + days * 86400000).toISOString();
const seatsGone = {
	message: 'This departure does not have enough seats left or can no longer be booked.',
	extensions: { code: 'BAD_REQUEST' },
};
const changed = {
	message: 'This action is not available for the booking in its current state!',
	extensions: { code: 'CONFLICT' },
};
const changedText = 'This record changed. Refresh and try again.';
const offlineText = 'Unable to reach the server. Please retry.';
const operations = (kind, names) =>
	Object.fromEntries(
		names.map((name) => [name, apollo.gql(`${kind} ${name}($input: Input) { result: ${name}(input: $input) }`)]),
	);

async function environment(work) {
	const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'];
	const saved = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
	const warn = console.warn;
	console.warn = () => {}; // Queries named in refetchQueries are not on these small test pages.
	const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
	Object.assign(global, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
	global.IS_REACT_ACT_ENVIRONMENT = false;
	// jsdom has no layout, so this only records what would be scrolled into view.
	const scrolled = [];
	dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
		scrolled.push({ element: this, ...options });
	};
	// The API: lists return state.rows that match the filter, mutations run state.answer.
	const state = { rows: [], tour: null, requests: [], loads: 0, answer: () => {} };
	const link = new apollo.ApolloLink(
		({ operationName, variables }) =>
			new apollo.Observable((observer) => {
				setTimeout(() => {
					if (state.offline) return observer.error(new TypeError('Failed to fetch'));
					let data;
					if (/BOOKINGS|TOURS|MY_REVIEWS/.test(operationName)) {
						if (operationName !== 'MY_REVIEWS') state.loads++;
						const { bookingStatus, tourStatus } = variables.input.search;
						const list = operationName === 'MY_REVIEWS' ? [] : state.rows;
						data = {
							list: list
								.filter((row) => !bookingStatus || row.bookingStatus === bookingStatus)
								.filter((row) => !tourStatus || row.tourStatus === tourStatus)
								.map((row) => ({ ...row, page: variables.input.page })),
							metaCounter: [{ total: 30 }],
						};
					} else {
						state.requests.push({ operationName, variables });
						const error = state.answer(variables);
						if (error) {
							observer.next({ data: null, errors: [error] });
							return observer.complete();
						}
						data = { _id: 'new', bookingCode: 'TL-NEW', bookingStatus: 'PENDING', paymentStatus: 'UNPAID' };
					}
					observer.next({ data: { result: data } });
					observer.complete();
				}, 10);
			}),
	);
	const h = React.createElement;
	const box = ({ children, component = 'div', className, onSubmit }) => h(component, { className, onSubmit }, children);
	const memberVar = apollo.makeVar(null);
	const shared = {
		'next-i18next': {
			useTranslation: () => ({
				t: (key, values = {}) => key.replace(/{{(\w+)}}/g, (_, name) => values[name] ?? ''),
				i18n: { language: 'en' },
			}),
		},
		'next/link': { __esModule: true, default: ({ children }) => h('a', null, children) },
		'next/image': { __esModule: true, default: () => null },
		'@mui/material': {
			...Object.fromEntries(['Box', 'Stack', 'Typography', 'CardContent'].map((name) => [name, box])),
			Card: ({ children }) => h('article', null, children),
			Alert: React.forwardRef(function Alert({ children, severity }, ref) {
				return h('div', { ref, role: 'alert', 'data-severity': severity }, children);
			}),
			Button: ({ children, onClick, disabled, type = 'button' }) => h('button', { onClick, disabled, type }, children),
			CircularProgress: () => h('progress'),
			MenuItem: ({ value, children }) => h('option', { value }, children),
			Pagination: ({ onChange }) => h('button', { onClick: () => onChange(null, 2) }, 'Page 2'),
			TextField: ({ select, label, value, onChange, children }) =>
				h(select ? 'select' : 'input', { 'aria-label': label, 'data-value': value, value, onChange }, children),
		},
		'../../../apollo/store': { memberVar, sessionVar: apollo.makeVar('authenticated') },
		'../../../apollo/user/triplink': {
			...operations('query', ['MY_BOOKINGS', 'AGENT_BOOKINGS', 'MY_REVIEWS', 'AGENT_TOURS']),
			...operations('mutation', [
				'CREATE_BOOKING',
				'PAY_BOOKING',
				'CONFIRM_BOOKING',
				'CANCEL_BOOKING',
				'REJECT_BOOKING',
				'COMPLETE_BOOKING',
				'CREATE_REVIEW',
				'CREATE_TOUR',
				'UPDATE_TOUR',
			]),
		},
		'../../../apollo/admin/triplink': {
			...operations('query', ['ADMIN_BOOKINGS', 'ADMIN_TOURS']),
			...operations('mutation', ['ADMIN_REFUND', 'ADMIN_EXPIRE', 'ADMIN_TOUR_UPDATE']),
		},
		'../../types/triplink': load('libs/types/triplink/index.ts'),
		'../../triplink/rules': load('libs/triplink/rules.ts'),
		'../../triplink/locale': { formatCurrency: String },
		'../../triplink/errors': load('libs/triplink/errors.ts'),
		'../../uploads': {},
	};
	shared['./Common'] = load('libs/components/triplink/Common.tsx', shared);
	const components = {
		...load('libs/components/triplink/Bookings.tsx', shared),
		...load('libs/components/triplink/TourManagement.tsx', shared),
	};
	const root = createRoot(document.getElementById('root'));
	const client = new apollo.ApolloClient({ link, cache: new apollo.InMemoryCache() });
	const until = async (check, what) => {
		for (const end = Date.now() + 3000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 5)))
			if (check()) return;
		assert.fail(`Timed out: ${what}`);
	};
	const page = {
		show: async (type, name, props) => {
			memberVar({ _id: 'member', memberType: type });
			root.render(h(apollo.ApolloProvider, { client }, h(components[name], props)));
			await until(
				() => document.querySelector('article, form, [role="alert"]') && !document.querySelector('progress'),
				name,
			);
		},
		cards: () => [...document.querySelectorAll('article')],
		card: (text) => page.cards().find((card) => card.textContent.includes(text)),
		button: (text, within = document) =>
			[...within.querySelectorAll('button')].find((button) => button.textContent === text),
		// The notice about simulated payments is always there.
		messages: () =>
			[...document.querySelectorAll('[role="alert"]')].filter((item) => !item.textContent.startsWith('Payments and')),
		texts: () => page.messages().map((message) => message.textContent),
		message: async (text) => {
			await until(() => page.texts().includes(text), `message "${text}" in ${JSON.stringify(page.texts())}`);
			assert.deepEqual(page.texts(), [text]);
			await until(() => scrolled.at(-1)?.element === page.messages()[0], `scroll to "${text}"`);
			assert.equal(scrolled.at(-1).block, 'nearest');
			return page.messages()[0];
		},
		choose: async (label, value) => {
			const field = document.querySelector(`[aria-label="${label}"]`);
			Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
			field.dispatchEvent(new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
			await new Promise((resolve) => setTimeout(resolve, 20));
		},
		settle: () => new Promise((resolve) => setTimeout(resolve, 80)),
	};
	try {
		await work({ state, page, until, scrolled });
	} finally {
		root.unmount();
		await new Promise((resolve) => setTimeout(resolve, 30));
		client.stop();
		dom.window.close();
		console.warn = warn;
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(global, key, descriptor);
			else delete global[key];
		}
	}
}
const isBelow = (message, button) =>
	Boolean(button.compareDocumentPosition(message) & window.Node.DOCUMENT_POSITION_FOLLOWING);
const booking = (code, values = {}) => ({
	_id: code,
	bookingCode: code,
	bookingStatus: 'PENDING',
	paymentStatus: 'UNPAID',
	selectedDate: day(7),
	selectedEndDate: day(8),
	numberOfPeople: 2,
	unitPrice: 100,
	totalPrice: 200,
	tourId: 'tour',
	tourDateId: 'date',
	tourData: { tourTitle: 'A tour', tourStatus: 'ACTIVE', tourAvailableDates: [] },
	...values,
});
const past = { selectedDate: day(-3), selectedEndDate: day(-2) };
const cancelled = { tourTitle: 'A tour', tourStatus: 'CANCELLED', tourAvailableDates: [] };
const actions = [
	['AGENT', 'Confirm and reserve seats', {}, { bookingStatus: 'CONFIRMED' }],
	['AGENT', 'Reject', {}, { bookingStatus: 'REJECTED' }, 'Reason (3–500 characters)'],
	[
		'AGENT',
		'Complete trip',
		{ bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past },
		{ bookingStatus: 'COMPLETED' },
	],
	['USER', 'Cancel unpaid booking', {}, { bookingStatus: 'CANCELLED' }, 'Reason (3–500 characters)'],
	['USER', 'Simulate payment', { bookingStatus: 'CONFIRMED' }, { paymentStatus: 'PAID' }],
	[
		'USER',
		'Publish review',
		{ bookingStatus: 'COMPLETED', paymentStatus: 'PAID', ...past },
		{},
		'Review (3–2000 characters)',
	],
	['ADMIN', 'Expire unpaid booking', past, { bookingStatus: 'CANCELLED' }],
	[
		'ADMIN',
		'Simulate refund',
		{ bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourData: cancelled },
		{ paymentStatus: 'REFUNDED' },
		'Reason (3–500 characters)',
	],
];
for (const [type, label, before, after, reason] of actions)
	test(`${type} "${label}" shows its message below the button of the same booking`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = [booking('TL-1', before), booking('TL-2', { bookingStatus: 'REJECTED' })];
			window.confirm = () => true;
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN' });
			await until(() => page.button(label), label);
			const card = page.card('TL-1');
			if (reason) await page.choose(reason, 'A good reason');

			// Refused: the message is below the button that was pressed.
			const button = page.button(label, card);
			state.answer = () => changed;
			button.click();
			const refusal = await page.message(changedText);
			assert.ok(card.contains(refusal), 'on the card that was used');
			assert.ok(isBelow(refusal, button), 'below the button');

			// Successful: the reload keeps the card and its message.
			let removed = false;
			const observer = new window.MutationObserver(() => (removed ||= !document.contains(card)));
			observer.observe(document.body, { childList: true, subtree: true });
			const loads = state.loads;
			state.answer = () => {
				state.rows = [booking('TL-1', { ...before, ...after }), state.rows[1]];
			};
			page.button(label, card).click();
			assert.ok(card.contains(await page.message('Saved')), 'on the card that was used');
			assert.ok(state.loads > loads, 'reloaded');
			await page.settle();
			assert.deepEqual(page.texts(), ['Saved']);
			assert.equal(removed, false, 'the card stays on the page during the reload');
			observer.disconnect();
		}));
test('a refused booking action loads the current booking and keeps its message', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-1'), booking('TL-2')];
		await page.show('AGENT', 'BookingsPanel');
		// The traveler cancelled while the list was open.
		state.answer = () => {
			state.rows = [booking('TL-1', { bookingStatus: 'CANCELLED' }), booking('TL-2')];
			return changed;
		};
		page.button('Confirm and reserve seats', page.card('TL-1')).click();
		assert.ok(page.card('TL-1').contains(await page.message(changedText)));
		await page.settle();
		assert.equal(state.loads, 2);
		assert.match(page.card('TL-1').textContent, /Booking status: CANCELLED/);
		assert.equal(page.button('Confirm and reserve seats', page.card('TL-1')), undefined);
		assert.ok(page.button('Confirm and reserve seats', page.card('TL-2')));
		assert.deepEqual(page.texts(), [changedText]);
	}));
test('an unreachable server does not replace the booking list with an error', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-1')];
		await page.show('AGENT', 'BookingsPanel');
		state.offline = true;
		page.button('Confirm and reserve seats').click();
		assert.ok(page.card('TL-1').contains(await page.message(offlineText)));
		await page.settle();
		assert.equal(page.cards().length, 1);
		assert.deepEqual(page.texts(), [offlineText]);
	}));
test('the message moves above the list when the booking leaves it, and goes away with another page or filter', () =>
	environment(async ({ state, page, until }) => {
		state.rows = [booking('TL-1'), booking('TL-2')];
		await page.show('AGENT', 'BookingsPanel');
		const confirmFirst = async () => {
			state.answer = () => {
				state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED' }), booking('TL-2')];
			};
			page.button('Confirm and reserve seats', page.card('TL-1')).click();
			await page.message('Saved');
			await page.settle();
			return page.messages()[0];
		};
		await page.choose('Booking status', 'PENDING');
		await until(() => page.cards().length === 2 && !document.querySelector('progress'), 'filtered list');
		const above = await confirmFirst();
		assert.equal(page.cards().length, 1);
		assert.ok(isBelow(page.card('TL-2'), above), 'above the list');

		let circle = false;
		const observer = new window.MutationObserver(() => {
			circle ||= Boolean(document.querySelector('progress')) && !page.cards().length;
		});
		observer.observe(document.body, { childList: true, subtree: true });
		await page.choose('Booking status', '');
		await until(() => page.cards().length === 2, 'whole list');
		observer.disconnect();
		assert.ok(circle, 'a loading circle instead of the old list');
		assert.deepEqual(page.texts(), []);

		state.rows = [booking('TL-1'), booking('TL-2')];
		await page.choose('Payment status', 'UNPAID');
		await until(() => page.button('Confirm and reserve seats', page.card('TL-1') ?? document.body), 'pending again');
		for (const change of [() => page.choose('Payment status', ''), () => page.button('Page 2').click()]) {
			assert.ok(page.card('TL-1').contains(await confirmFirst()));
			state.rows = [booking('TL-1'), booking('TL-2')];
			await change();
			await page.settle();
			assert.equal(page.cards().length, 2);
			assert.deepEqual(page.texts(), []);
		}
	}));
test('"Cancel" in a question sends nothing and shows no message', () =>
	environment(async ({ state, page }) => {
		const questions = [];
		window.confirm = (question) => {
			questions.push(question);
			return false;
		};
		state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED' })];
		await page.show('USER', 'BookingsPanel');
		page.button('Simulate payment').click();
		await page.settle();
		assert.deepEqual(page.texts(), []);

		state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourData: cancelled })];
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		await page.choose('Reason (3–500 characters)', 'A good reason');
		page.button('Simulate refund').click();
		await page.settle();
		assert.deepEqual(page.texts(), []);
		assert.deepEqual(questions, ['Simulate payment for this booking?', 'Simulate refund for this booking?']);
		assert.equal(state.requests.length, 0);
	}));

const departure = (id, availableSeats) => ({ _id: id, startDate: day(7), endDate: day(8), availableSeats });
const tour = (first, second, values = {}) => ({
	_id: 'tour',
	tourTitle: 'A tour',
	tourStatus: 'ACTIVE',
	tourPrice: 100,
	tourDiscountPrice: null,
	tourMaxGroupSize: 5,
	tourAvailableSeats: first + second,
	tourAvailableDates: [departure('first', first), departure('second', second)],
	...values,
});
const bookingForm = (work) =>
	environment(async (tools) => {
		const { page, state } = tools;
		let reloads = 0;
		// The tour page gives the form the tour that it loaded, and a function that loads it again.
		const show = (current) =>
			page.show('USER', 'BookingForm', {
				tour: current,
				onChanged: async () => {
					reloads++;
					await new Promise((resolve) => setTimeout(resolve, 10));
					await show(state.tour);
				},
			});
		await show(tour(3, 4));
		await page.choose('Departure', 'first');
		await page.choose('People', '2');
		const send = () =>
			document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
		await work({ ...tools, send, reloads: () => reloads });
	});
const departures = () =>
	[...document.querySelectorAll('[aria-label="Departure"] option')].map((option) => option.value);
test('a refused booking keeps its message above the button and shows the current seats', () =>
	bookingForm(async ({ state, page, send, reloads }) => {
		state.answer = () => {
			state.tour = tour(0, 4);
			return seatsGone;
		};
		send();
		const message = await page.message(seatsGone.message);
		const button = page.button('Request booking');
		assert.ok(isBelow(button, message), 'above the button');
		assert.ok(isBelow(message, document.querySelector('[aria-label="People"]')), 'below the fields');
		assert.equal(reloads(), 1);
		assert.deepEqual(departures(), ['', 'second']);
		assert.equal(document.querySelector('[aria-label="Departure"]').dataset.value, '');
		assert.equal(button.disabled, true);
		await page.choose('Departure', 'second');
		assert.equal(page.button('Request booking').disabled, false);
	}));
test('the message stays when the refused booking shows that the tour is sold out', () =>
	bookingForm(async ({ state, page, send }) => {
		state.answer = () => {
			state.tour = tour(0, 0, { tourStatus: 'SOLD_OUT' });
			return seatsGone;
		};
		send();
		await page.settle();
		assert.deepEqual(page.texts(), [seatsGone.message, 'This tour is not available for booking.']);
	}));
test('the booking form does not reload without an answer from the server or before sending', () =>
	bookingForm(async ({ state, page, send, reloads }) => {
		state.offline = true;
		send();
		await page.message(offlineText);
		await page.choose('People', '9');
		send();
		await page.message('Choose an available departure and valid group size.');
		assert.equal(reloads(), 0);
		assert.equal(state.requests.length, 0);
	}));
test('a saved booking shows one message at the button, and a later refusal replaces it', () =>
	bookingForm(async ({ state, page, send, reloads }) => {
		state.tour = tour(3, 4);
		send();
		const text = 'TL-NEW: PENDING / UNPAID. Seats are reserved after confirmation. My bookings';
		const message = await page.message(text);
		assert.ok(isBelow(message, document.querySelector('[aria-label="People"]')));
		assert.ok(isBelow(page.button('Request booking'), message));
		await page.settle();
		assert.deepEqual(page.texts(), [text]);
		assert.equal(reloads(), 1);
		state.answer = () => seatsGone;
		send();
		await page.message(seatsGone.message);
	}));

const ownedTour = (title, values = {}) => ({
	_id: title,
	tourTitle: title,
	tourStatus: 'ACTIVE',
	tourAvailableSeats: 0,
	tourBookingCount: 0,
	tourFeatured: false,
	tourImages: ['uploads/tour/a.jpg'],
	tourAvailableDates: [{}],
	tourItinerary: [{}],
	...Object.fromEntries(
		['Languages', 'Transportation', 'Meals', 'IncludedServices', 'ExcludedServices'].map((key) => [`tour${key}`, []]),
	),
	...values,
});
for (const [type, label, before, after] of [
	['AGENT', 'Cancel tour', {}, { tourStatus: 'CANCELLED' }],
	['ADMIN', 'COMPLETED', {}, { tourStatus: 'COMPLETED' }],
	['ADMIN', 'Feature', {}, { tourFeatured: true }],
])
	test(`${type} "${label}" shows its message on the same tour`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = [ownedTour('First'), ownedTour('Second', { tourStatus: 'CANCELLED' })];
			let answer = false;
			window.confirm = () => answer;
			await page.show(type, 'OwnedTours', { admin: type === 'ADMIN' });
			if (label !== 'Feature') {
				page.button(label).click();
				await page.settle();
				assert.deepEqual(page.texts(), []);
				assert.equal(state.requests.length, 0);
			}
			answer = true;
			state.answer = () => {
				state.rows = [ownedTour('First', { tourAvailableSeats: 7 }), state.rows[1]];
				return changed;
			};
			const button = page.button(label);
			button.click();
			const refusal = await page.message(changedText);
			assert.ok(page.card('First').contains(refusal));
			assert.ok(isBelow(refusal, button));
			await until(() => /7/.test(page.card('First').textContent), 'current seats');

			state.answer = () => {
				state.rows = [ownedTour('First', { ...before, ...after }), state.rows[1]];
			};
			page.button(label).click();
			assert.ok(page.card('First').contains(await page.message('Saved')));
		}));
test('the tour message moves above a filtered list and goes away when a tour is opened', () =>
	environment(async ({ state, page, until }) => {
		window.confirm = () => true;
		state.rows = [ownedTour('First', { tourStatus: 'DRAFT' }), ownedTour('Second', { tourStatus: 'DRAFT' })];
		await page.show('AGENT', 'OwnedTours');
		await page.choose('Status', 'DRAFT');
		await until(() => page.cards().length === 2, 'filtered list');
		state.answer = () => {
			state.rows = [ownedTour('First', { tourStatus: 'PENDING' }), state.rows[1]];
		};
		page.button('Submit for approval', page.card('First')).click();
		await page.message('Saved');
		await page.settle();
		assert.equal(page.cards().length, 1);
		assert.ok(isBelow(page.card('Second'), await page.message('Saved')), 'above the list');
		page.button('Edit draft').click();
		await until(() => page.button('Back to tours'), 'tour form');
		page.button('Back to tours').click();
		await until(() => page.card('Second'), 'list again');
		await page.settle();
		assert.deepEqual(page.texts(), []);
	}));
test('booking statuses have readable English names', () => {
	const english = JSON.parse(fs.readFileSync('public/locales/en/common.json', 'utf8'));
	for (const status of ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'UNPAID', 'PAID', 'REFUNDED'])
		assert.equal(english[status], status[0] + status.slice(1).toLowerCase());
});
