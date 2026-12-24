const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { messagePage } = require('./helpers/message-page.cjs');

const environment = messagePage({
	files: ['../admin/AdminMenuList'],
	queries: ['ADMIN_OPEN_DECISIONS'],
	mutations: [],
	find: (_name, variables, state) => {
		state.variables = variables;
		return state.count;
	},
});
const items = () => [...document.querySelectorAll('.menu-item')];
const total = (count) => ({ metaCounter: [{ total: count }] });

test('the admin menu shows the number of open refund decisions only at the bookings', () =>
	environment(async ({ state, page, until }) => {
		state.count = total(3);
		await page.show('ADMIN', 'AdminMenuList');
		await until(() => items()[3].textContent.includes('3'), 'the number');
		assert.deepEqual(
			items().filter((item) => /\d/.test(item.textContent)),
			[items()[3]],
		);
		const [seen, spoken] = items()[3].querySelectorAll('.open-decisions, .open-decisions + *');
		assert.equal(seen.textContent, '3');
		assert.equal(seen.getAttribute('aria-hidden'), 'true', 'a screen reader does not read the number twice');
		assert.equal(spoken.textContent, 'Open refund decisions: 3');
		// Exactly the bookings behind "Show open refund decisions", without loading the whole list.
		assert.deepEqual(state.variables, {
			input: {
				page: 1,
				limit: 1,
				search: { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourStatus: 'CANCELLED' },
			},
		});
	}));
for (const [name, count] of [
	['without open decisions', { metaCounter: [] }],
	['with a total of zero', total(0)],
	['if the number cannot be loaded', { message: 'No count', extensions: { code: 'INTERNAL_SERVER_ERROR' } }],
])
	test(`the admin menu has no number ${name}`, () =>
		environment(async ({ state, page }) => {
			state.count = count;
			await page.show('ADMIN', 'AdminMenuList');
			await page.settle();
			assert.equal(state.loaded.length, 1);
			assert.deepEqual(
				items().map((item) => item.textContent),
				['Dashboard', 'Members', 'Tours', 'Bookings', 'Reviews', 'Community']
					.concat('Help Center: FAQs')
					.concat('Help Center: Notices'),
			);
		}));
test('the admin menu starts with the dashboard and every entry opens its own page', () =>
	environment(async ({ state, page }) => {
		state.count = total(0);
		await page.show('ADMIN', 'AdminMenuList');
		assert.deepEqual(
			[...document.querySelectorAll('a')].map((link) => link.getAttribute('href')),
			['', '/users', '/tours', '/bookings', '/reviews', '/community', '/cs/faq', '/cs/notice'].map(
				(path) => `/_admin${path}`,
			),
		);
	}));
test('the text for screen readers exists in every language', () => {
	const key = 'Open refund decisions: {{count}}';
	const [english, ...others] = ['en', 'kr', 'uz'].map((locale) =>
		JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8')),
	);
	assert.equal(english[key], key);
	for (const words of others) assert.ok(words[key]?.includes('{{count}}') && words[key] !== key);
});
