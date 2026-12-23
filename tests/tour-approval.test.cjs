const test = require('node:test');
const assert = require('node:assert/strict');
const { messagePage, isBelow, offlineText } = require('./helpers/message-page.cjs');

const environment = messagePage({
	files: ['Bookings', 'Members', 'TourDetail', 'TourManagement'],
	queries: ['AGENT_TOURS', 'ADMIN_TOURS'],
	mutations: ['CREATE_TOUR', 'UPDATE_TOUR', 'ADMIN_TOUR_UPDATE', 'CREATE_BOOKING', 'TOGGLE_FAVORITE'],
	find: (_name, { input }, { rows }) =>
		rows.filter((row) => !input.search.tourStatus || row.tourStatus === input.search.tourStatus),
});
const tour = (title, values = {}) => ({
	_id: title,
	tourTitle: title,
	tourDescription: 'Two days in the old city',
	tourDestination: 'Seoul',
	tourCountry: 'Korea',
	tourCity: 'Seoul',
	tourStatus: 'PENDING',
	tourPrice: 100,
	tourDiscountPrice: null,
	tourDurationDays: 2,
	tourMaxGroupSize: 4,
	tourCategory: 'CITY',
	tourDifficulty: 'EASY',
	tourAccommodation: 'A small hotel',
	tourAvailableSeats: 4,
	tourAverageRating: 0,
	tourReviewCount: 0,
	tourBookingCount: 0,
	tourFavoriteCount: 0,
	tourFeatured: false,
	tourImages: ['uploads/tour/first.jpg', 'uploads/tour/second.jpg'],
	tourAvailableDates: [
		{ _id: 'date', startDate: '2035-01-01T00:00:00.000Z', endDate: '2035-01-02T00:00:00.000Z', availableSeats: 4 },
	],
	tourItinerary: [{ day: 1, title: 'Arrival', description: 'A walk in the city' }],
	tourLanguages: ['English'],
	tourTransportation: ['Bus'],
	tourMeals: ['Breakfast'],
	tourIncludedServices: ['Guide'],
	tourExcludedServices: ['Flights'],
	agentId: 'agent',
	agentData: { _id: 'agent', memberNick: 'agent', memberFullname: 'Travel agent', memberImage: '' },
	updatedAt: '2026-12-24T10:00:00.123Z',
	...values,
});
const changedTour = {
	message: 'This tour has changed. Check the current version and try again.',
	extensions: { code: 'CONFLICT' },
};
const changedText = 'This tour has changed since you opened it. Check the current version before you publish it.';
const text = () => document.body.textContent;
// Chrome returns a promise here. An effect that passes it on to React crashes the page when the tour closes.
const scrollLikeChrome = () => {
	const { prototype } = window.HTMLElement;
	const { scrollIntoView } = prototype;
	prototype.scrollIntoView = function (options) {
		scrollIntoView.call(this, options);
		return Promise.resolve();
	};
};
const admin = (page) => {
	scrollLikeChrome();
	return page.show('ADMIN', 'OwnedTours', { admin: true });
};
const open = async ({ page, until }, title) => {
	page.button('View tour', page.card(title)).click();
	await until(() => page.button('Back to tours'), 'the tour');
};

test('an admin sees the whole tour, and can publish a waiting tour only there', () =>
	environment(async ({ state, page, until, scrolled }) => {
		window.confirm = () => true;
		state.rows = [tour('First'), tour('Second', { tourStatus: 'SOLD_OUT' })];
		await admin(page);
		const labels = (title) => [...page.card(title).querySelectorAll('button')].map((button) => button.textContent);
		assert.deepEqual(labels('First'), ['View tour', 'DRAFT', 'CANCELLED']);
		assert.deepEqual(labels('Second'), ['View tour', 'ACTIVE', 'COMPLETED', 'CANCELLED']);
		await open({ page, until }, 'First');
		assert.equal(page.cards().length, 0, 'the tour replaces the list');
		assert.equal(scrolled.at(-1).block, 'start');
		for (const part of ['First', 'Two days in the old city', '$100', 'Arrival', 'A walk in the city', 'A small hotel'])
			assert.ok(text().includes(part), part);
		for (const part of ['English', 'Bus', 'Breakfast', 'Guide', 'Flights', 'Travel agent', '4 seats'])
			assert.ok(text().includes(part), part);
		const photos = [...document.querySelectorAll('img')].map((image) => image.getAttribute('src'));
		for (const photo of state.rows[0].tourImages)
			assert.ok(
				photos.some((source) => source.endsWith(photo)),
				photo,
			);
		assert.equal(document.querySelector('form'), null, 'an admin cannot book');
		state.answer = () => {
			state.rows = [tour('First', { tourStatus: 'ACTIVE' }), state.rows[1]];
		};
		page.button('Publish').click();
		const message = await page.message('Saved');
		assert.ok(page.card('First').contains(message));
		assert.deepEqual(state.requests, [
			{
				operationName: 'ADMIN_TOUR_UPDATE',
				variables: {
					input: { tourId: 'First', tourStatus: 'ACTIVE', expectedUpdatedAt: '2026-12-24T10:00:00.123Z' },
				},
			},
		]);
	}));

test('a tour that changed after it was opened is not published, and the current version is shown', () =>
	environment(async ({ state, page, until }) => {
		window.confirm = () => true;
		state.rows = [tour('First')];
		await admin(page);
		await open({ page, until }, 'First');
		state.rows = [tour('First', { tourTitle: 'A new title', tourPrice: 999, updatedAt: '2026-12-24T10:05:00.456Z' })];
		assert.ok(!text().includes('A new title'));
		state.answer = ({ input }) => {
			if (input.expectedUpdatedAt !== state.rows[0].updatedAt) return changedTour;
			state.rows = [{ ...state.rows[0], tourStatus: 'ACTIVE' }];
		};
		page.button('Publish').click();
		const message = await page.message(changedText);
		assert.ok(text().includes('A new title') && text().includes('$999'), text());
		assert.ok(isBelow(message, page.button('Publish')));
		assert.ok(page.button('Back to tours'), 'the tour stays open');
		page.button('Publish').click();
		await page.message('Saved');
		assert.deepEqual(
			state.requests.map(({ variables }) => variables.input.expectedUpdatedAt),
			['2026-12-24T10:00:00.123Z', '2026-12-24T10:05:00.456Z'],
		);
	}));

test('the reason is above the list when the tour left it, and the tour does not open again later', () =>
	environment(async ({ state, page, until }) => {
		window.confirm = () => true;
		state.rows = [tour('First'), tour('Second')];
		await admin(page);
		await page.choose('Status', 'PENDING');
		await until(() => page.cards().length === 2, 'filtered list');
		await open({ page, until }, 'First');
		state.answer = () => {
			state.rows = [tour('First', { tourStatus: 'DRAFT' }), state.rows[1]];
			return changedTour;
		};
		page.button('Publish').click();
		await until(() => page.card('Second'), 'the list');
		assert.ok(isBelow(page.card('Second'), await page.message(changedText)));
		await page.choose('Status', '');
		await until(() => page.card('First'), 'all tours');
		await page.settle();
		assert.equal(page.button('Back to tours'), undefined);
		assert.deepEqual(page.texts(), []);
	}));

for (const label of ['DRAFT', 'CANCELLED'])
	for (const place of ['list', 'tour'])
		test(`"${label}" in the ${place} also works when the tour has changed`, () =>
			environment(async ({ state, page, until }) => {
				window.confirm = () => true;
				state.rows = [tour('First')];
				await admin(page);
				if (place === 'tour') await open({ page, until }, 'First');
				state.answer = () => {
					state.rows = [tour('First', { tourStatus: label })];
				};
				page.button(label).click();
				const message = await page.message('Saved');
				assert.ok(page.card('First').contains(message));
				assert.deepEqual(state.requests[0].variables, { input: { tourId: 'First', tourStatus: label } });
			}));

test('without an answer the tour stays open, and "Back to tours" removes the message', () =>
	environment(async ({ state, page, until }) => {
		let answer = false;
		window.confirm = () => answer;
		state.rows = [tour('First')];
		await admin(page);
		await open({ page, until }, 'First');
		page.button('Publish').click();
		await page.settle();
		assert.equal(state.requests.length, 0, '"Cancel" in the question sends nothing');
		answer = true;
		state.offline = true;
		page.button('Publish').click();
		await page.message(offlineText);
		assert.ok(text().includes('Two days in the old city'));
		page.button('Back to tours').click();
		await until(() => page.card('First'), 'the list');
		assert.deepEqual(page.texts(), []);
	}));

test('an agent has no approval, and learns that a tour was published during an edit', () =>
	environment(async ({ state, page, until }) => {
		state.rows = [tour('First')];
		await page.show('AGENT', 'OwnedTours');
		assert.equal(page.button('View tour'), undefined);
		page.button('Edit draft').click();
		await until(() => page.button('Save draft'), 'tour form');
		await page.choose('tourTitle', 'My new title');
		state.answer = () => {
			state.rows = [tour('First', { tourStatus: 'ACTIVE' })];
			return {
				message: 'Published tours cannot be edited. Only their status can be changed.',
				extensions: { code: 'FORBIDDEN' },
			};
		};
		page.send();
		// The form always has a notice about departure times as well.
		await until(() => page.texts().includes('This tour is published, so it can no longer be edited.'), 'the reason');
		assert.equal(page.field('tourTitle').value, 'My new title', 'the typed text stays');
		assert.ok(!('expectedUpdatedAt' in state.requests[0].variables.input));
		page.button('Back to tours').click();
		await until(() => page.card('First'), 'the list');
		assert.ok(page.button('Resubmit for approval'), 'the list shows the published tour');
		assert.equal(page.button('Edit draft'), undefined);
	}));

for (const [content, remove, empty] of [
	['photos', 'Remove image', { tourImages: [] }],
	['departures', 'Remove departure', { tourAvailableDates: [], tourAvailableSeats: 0 }],
	['itinerary', 'Remove day', { tourItinerary: [] }],
])
	test(`a waiting tour keeps its ${content}, and a draft can lose them`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = [tour('First'), tour('Second', { tourStatus: 'DRAFT' })];
			await page.show('AGENT', 'OwnedTours');
			const removeAll = async (title) => {
				page.button('Edit draft', page.card(title)).click();
				await until(() => page.button('Save draft'), 'tour form');
				while (page.button(remove)) {
					page.button(remove).click();
					await page.settle();
				}
				page.send();
			};
			await removeAll('First');
			await until(
				() =>
					page
						.texts()
						.includes(
							'A tour that is waiting for approval needs photos, departures and an itinerary. Return it to draft if you want to remove them.',
						),
				'the reason',
			);
			assert.equal(state.requests.length, 0, 'nothing is sent');
			page.button('Back to tours').click();
			await until(() => page.card('Second'), 'the list');
			await removeAll('Second');
			await page.message('Saved');
			const { input } = state.requests[0].variables;
			assert.equal(input.tourId, 'Second');
			for (const [field, value] of Object.entries(empty)) assert.deepEqual(input[field], value);
		}));
