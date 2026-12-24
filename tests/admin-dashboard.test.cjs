const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { messagePage } = require('./helpers/message-page.cjs');

const failure = { message: 'No numbers', extensions: { code: 'INTERNAL_SERVER_ERROR' } };
const dashboard = messagePage({
	files: ['../admin/Dashboard'],
	queries: ['ADMIN_STATISTICS', 'ADMIN_OPEN_DECISIONS'],
	mutations: [],
	find: (name, variables, state) => {
		if (name === 'ADMIN_STATISTICS') return state.statistics;
		state.variables = variables;
		return state.decisions;
	},
});
const statistics = {
	memberCount: 1200,
	userCount: 1040,
	agentCount: 158,
	tourCount: 48,
	publicTourCount: 31,
	pendingTourCount: 3,
	bookingCount: 310,
	paidAmount: 42300.5,
	refundedAmount: 1250,
};
const total = (count) => ({ metaCounter: count ? [{ total: count }] : [] });
const decisions = () =>
	[...document.querySelectorAll('.admin-dashboard__decisions a')].map((link) => [
		link.getAttribute('href'),
		...[...link.children].map((part) => part.textContent),
	]);
const totals = () =>
	[...document.querySelectorAll('.admin-dashboard__totals > div')].map((card) =>
		[...card.children].map((part) => part.textContent),
	);

test('the dashboard shows what waits for a decision and the totals of the platform', () =>
	dashboard(async ({ state, page, until }) => {
		Object.assign(state, { statistics, decisions: total(2) });
		await page.show('ADMIN', 'Dashboard');
		await until(() => totals().length && decisions()[1][1] === '2', 'the numbers');
		assert.equal(document.querySelector('h1').textContent, 'Dashboard');
		assert.deepEqual(decisions(), [
			['/_admin/tours?status=PENDING', '3', 'Tours waiting for approval'],
			['/_admin/bookings?decisions=open', '2', 'Open refund decisions'],
		]);
		assert.equal(document.querySelectorAll('.admin-dashboard__decisions .is-waiting').length, 2);
		// PAID and REFUNDED are the keys of the texts for the payment status.
		assert.deepEqual(totals(), [
			['Members', '1,200', 'Travelers: 1,040 · Agents: 158'],
			['Tours', '48', 'Visible to everyone: 31'],
			['Bookings', '310'],
			['PAID', '$42,300.50', 'Without refunded bookings'],
			['REFUNDED', '$1,250.00'],
		]);
		assert.match(document.body.textContent, /Payments are simulated\. .*not income of the platform\./);
		assert.doesNotMatch(document.body.textContent, /revenue/i);
		assert.deepEqual(state.variables, {
			input: {
				page: 1,
				limit: 1,
				search: { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourStatus: 'CANCELLED' },
			},
		});
		assert.deepEqual(state.loaded.sort(), ['ADMIN_OPEN_DECISIONS', 'ADMIN_STATISTICS'], 'loads nothing twice');
	}));
test('without open decisions the dashboard shows zero and highlights nothing', () =>
	dashboard(async ({ state, page, until }) => {
		Object.assign(state, { statistics: { ...statistics, pendingTourCount: 0 }, decisions: total(0) });
		await page.show('ADMIN', 'Dashboard');
		await until(() => totals().length && decisions()[1][1] === '0', 'the numbers');
		assert.deepEqual(
			decisions().map(([, number]) => number),
			['0', '0'],
		);
		assert.equal(document.querySelector('.is-waiting'), null);
	}));
test('"Refresh" loads both numbers again and keeps the old ones until then', () =>
	dashboard(async ({ state, page, until }) => {
		Object.assign(state, { statistics, decisions: total(2) });
		await page.show('ADMIN', 'Dashboard');
		await until(() => totals().length && decisions()[1][1] === '2', 'the numbers');
		Object.assign(state, {
			statistics: { ...statistics, bookingCount: 311, pendingTourCount: 4 },
			decisions: total(5),
		});
		page.button('Refresh').click();
		await until(() => page.button('Refresh').disabled, 'the button waits');
		assert.equal(totals()[2][1], '310');
		assert.equal(document.querySelector('progress'), null);
		await until(() => totals()[2][1] === '311' && decisions()[1][1] === '5', 'the new numbers');
		assert.equal(decisions()[0][1], '4');
		await until(() => !page.button('Refresh').disabled, 'the button works again');
		assert.equal(state.loaded.length, 4);
	}));
test('the dashboard explains an error and loads the totals again with "Retry"', () =>
	dashboard(async ({ state, page, until }) => {
		Object.assign(state, { statistics: failure, decisions: total(2) });
		await page.show('ADMIN', 'Dashboard');
		await until(() => page.messages().length, 'the error');
		assert.deepEqual(totals(), []);
		state.statistics = statistics;
		page.button('Retry').click();
		await until(() => totals().length, 'the totals');
		assert.deepEqual(page.messages(), []);
	}));
test('the totals stay when only the refund decisions cannot be loaded', () =>
	dashboard(async ({ state, page, until }) => {
		Object.assign(state, { statistics, decisions: failure });
		await page.show('ADMIN', 'Dashboard');
		const missing = [
			'/_admin/bookings?decisions=open',
			'—',
			'Open refund decisions',
			'This number could not be loaded. Use "Refresh" to try again.',
		];
		await until(() => totals().length && decisions()[1].length === missing.length, 'the hint');
		assert.deepEqual(decisions()[1], missing);
		assert.equal(document.querySelectorAll('.is-waiting').length, 1);
		assert.equal(totals().length, 5);
		// An old number would look like the current one.
		state.decisions = total(2);
		page.button('Refresh').click();
		await until(() => decisions()[1][1] === '2', 'the number');
		state.decisions = failure;
		page.button('Refresh').click();
		await until(() => decisions()[1][1] === '—', 'no old number');
	}));

const openDecision = { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourStatus: 'CANCELLED' };
for (const { name, file, query, address, filtered, invalid } of [
	{
		name: 'tours',
		file: 'TourManagement',
		query: 'ADMIN_TOURS',
		address: { status: 'PENDING' },
		filtered: { tourStatus: 'PENDING' },
		invalid: { status: ['PENDING', 'X'] },
	},
	{
		name: 'bookings',
		file: 'Bookings',
		query: 'ADMIN_BOOKINGS',
		address: { decisions: 'open' },
		filtered: openDecision,
		invalid: { decisions: 'x' },
	},
])
	test(`the ${name} page starts with the filter from the dashboard, and without it from the menu`, () =>
		messagePage({
			files: ['Bookings', 'Members', 'TourDetail', 'TourManagement', `../../../pages/_admin/${name}/index`],
			queries: ['ADMIN_TOURS', 'ADMIN_BOOKINGS', 'ADMIN_OPEN_DECISIONS'],
			mutations: ['CREATE_TOUR', 'UPDATE_TOUR', 'ADMIN_TOUR_UPDATE', 'CREATE_BOOKING', 'TOGGLE_FAVORITE'].concat(
				['PAY_BOOKING', 'CONFIRM_BOOKING', 'CANCEL_BOOKING', 'REJECT_BOOKING', 'COMPLETE_BOOKING', 'ADMIN_REFUND'],
				['ADMIN_DECLINE_REFUND', 'ADMIN_EXPIRE', 'CREATE_REVIEW'],
			),
			find: (operation, { input }, state) => {
				if (operation === query) (state.searches ??= []).push(input.search);
				return { list: [], ...total(0) };
			},
		})(async ({ state, page, until }) => {
			const component = name === 'tours' ? 'AdminTours' : 'Page';
			// After a reload, the address is only known a moment later.
			state.starting = true;
			const shown = page.show('ADMIN', component);
			await page.settle();
			assert.equal(state.searches, undefined);
			Object.assign(state, { starting: false, address });
			await Promise.all([shown, page.show('ADMIN', component)]);
			await until(() => state.searches?.length, file);
			assert.deepEqual(state.searches, [filtered], 'never loads the whole list first');
			// The entry in the menu opens the same page without the filter.
			state.address = {};
			await page.show('ADMIN', component);
			await until(() => state.searches.length === 2, 'the whole list');
			assert.deepEqual(state.searches[1], {});
			state.address = invalid;
			await page.show('ADMIN', component);
			await page.settle();
			assert.equal(state.searches.length, 2, 'an unknown value is no filter');
		}));
test('the admin area is opened with its dashboard', () => {
	for (const file of ['Top', 'triplink/Workspace', 'layout/LayoutAdmin'])
		assert.deepEqual(
			fs.readFileSync(`libs/components/${file}.tsx`, 'utf8').match(/(?<=['"])\/_admin[^'"]*/g),
			['/_admin'],
			file,
		);
	assert.doesNotMatch(fs.readFileSync('pages/_admin/index.tsx', 'utf8'), /redirect/);
});
test('the texts of the dashboard exist in every language', () => {
	const source = fs.readFileSync('libs/components/admin/Dashboard.tsx', 'utf8');
	const keys = [...source.matchAll(/\bt\(\s*(['"])(.+?)\1\s*[,)]/g)].map(([, , key]) => key);
	assert.ok(keys.length > 10);
	const [english, ...others] = ['en', 'kr', 'uz'].map((locale) =>
		JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8')),
	);
	for (const key of keys) {
		assert.ok(english[key], key);
		for (const words of others) assert.ok(words[key] && words[key] !== english[key], key);
	}
});
