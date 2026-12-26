const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { messagePage, isBelow, offlineText } = require('./helpers/message-page.cjs');

const day = (days) => new Date(Date.now() + days * 86400000).toISOString();
const seatsGone = {
	message: 'This departure does not have enough seats left or can no longer be booked.',
	extensions: { code: 'BAD_REQUEST' },
};
const departureGone = {
	message: 'The booked departure was moved or removed, so this booking can only be rejected.',
	extensions: { code: 'BAD_REQUEST' },
};
const departureMoved = {
	message: 'This departure was moved or removed. Check the current dates.',
	extensions: { code: 'NOT_FOUND' },
};
const changed = {
	message: 'This action is not available for the booking in its current state!',
	extensions: { code: 'CONFLICT' },
};
const changedText = 'This record changed. Refresh and try again.';
const environment = messagePage({
	files: ['Bookings', 'Members', 'TourDetail', 'TourManagement'],
	queries: [
		'MY_BOOKINGS',
		'TOUR_BOOKINGS',
		'AGENT_BOOKINGS',
		'ADMIN_BOOKINGS',
		'ADMIN_OPEN_DECISIONS',
		'MY_REVIEWS',
		'AGENT_TOURS',
		'ADMIN_TOURS',
	],
	mutations: [
		'CREATE_BOOKING',
		'PAY_BOOKING',
		'CONFIRM_BOOKING',
		'CANCEL_BOOKING',
		'REJECT_BOOKING',
		'COMPLETE_BOOKING',
		'ADMIN_REFUND',
		'ADMIN_DECLINE_REFUND',
		'ADMIN_EXPIRE',
		'CREATE_REVIEW',
		'CREATE_TOUR',
		'UPDATE_TOUR',
		'ADMIN_TOUR_UPDATE',
	],
	saved: { _id: 'new', bookingCode: 'TL-NEW', bookingStatus: 'PENDING', paymentStatus: 'UNPAID' },
	find: (name, { input }, { rows, countFails, mine = [] }) => {
		if (name === 'TOUR_BOOKINGS') return input.search.tourId === 'tour' ? mine : [];
		const { bookingStatus, paymentStatus, tourStatus } = input.search;
		if (name === 'MY_REVIEWS') return [];
		const found = rows
			.filter((row) => !bookingStatus || row.bookingStatus === bookingStatus)
			.filter((row) => !paymentStatus || row.paymentStatus === paymentStatus)
			.filter((row) => !tourStatus || (row.tourData ?? row).tourStatus === tourStatus);
		if (name !== 'ADMIN_OPEN_DECISIONS') return found;
		if (countFails) return { message: 'No count', extensions: { code: 'INTERNAL_SERVER_ERROR' } };
		// Like the API: without a result there is no total at all.
		return { metaCounter: found.length ? [{ total: found.length }] : [] };
	},
});
// How often the bookings were loaded. Reviews are loaded for some cards as well.
const loads = (state) => state.loaded.filter((name) => !['MY_REVIEWS', 'ADMIN_OPEN_DECISIONS'].includes(name)).length;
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
	tourData: { tourTitle: 'A tour', tourStatus: 'ACTIVE', tourAvailableDates: [{ _id: 'date' }] },
	...values,
});
// The hint about an open refund decision is always on such a booking, so it is not an answer to a button.
const ignoreHint = (page) => {
	const all = page.messages;
	page.messages = () => all().filter((item) => item.textContent !== adminDecides);
};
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
		{ bookingStatus: 'CONFIRMED', paymentStatus: 'PAID' },
		{ paymentStatus: 'REFUNDED' },
		'Reason (3–500 characters)',
	],
	[
		'ADMIN',
		'Decline refund',
		{ bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past, tourData: cancelled },
		{ bookingStatus: 'COMPLETED' },
		'Reason (3–500 characters)',
	],
];
for (const [type, label, before, after, reason] of actions)
	test(`${type} "${label}" shows its message below the button of the same booking`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = [booking('TL-1', before), booking('TL-2', { bookingStatus: 'REJECTED' })];
			window.confirm = () => true;
			ignoreHint(page);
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
			const earlier = loads(state);
			state.answer = () => {
				state.rows = [booking('TL-1', { ...before, ...after }), state.rows[1]];
			};
			const sent = state.requests.length;
			await page.doubleClick(page.button(label, card));
			assert.ok(card.contains(await page.message('Saved')), 'on the card that was used');
			assert.ok(loads(state) > earlier, 'reloaded');
			await page.settle();
			assert.equal(state.requests.length, sent + 1, 'a double click sends one request');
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
		assert.equal(loads(state), 2);
		assert.match(page.card('TL-1').textContent, /Booking status: CANCELLED/);
		assert.ok(!page.button('Confirm and reserve seats', page.card('TL-1')));
		assert.ok(page.button('Confirm and reserve seats', page.card('TL-2')));
		assert.deepEqual(page.texts(), [changedText]);
	}));
test('a booking without its departure says that it can only be rejected, and it can be', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-1'), booking('TL-2')];
		await page.show('AGENT', 'BookingsPanel');
		const card = page.card('TL-1');
		const button = page.button('Confirm and reserve seats', card);
		state.answer = () => departureGone;
		button.click();
		const refusal = await page.message(departureGone.message);
		assert.ok(card.contains(refusal), 'on the card that was used');
		assert.ok(isBelow(refusal, button), 'below the button');
		await page.settle();
		assert.deepEqual(page.texts(), [departureGone.message]);

		await page.choose('Reason (3–500 characters)', 'The departure has moved');
		state.answer = () => {
			state.rows = [booking('TL-1', { bookingStatus: 'REJECTED' }), booking('TL-2')];
		};
		page.button('Reject', page.card('TL-1')).click();
		await page.message('Saved');
		await page.settle();
		assert.match(page.card('TL-1').textContent, /Booking status: REJECTED/);
		assert.deepEqual(page.texts(), ['Saved']);
	}));
const hintText =
	'The booked departure was moved or removed, so the agent can no longer confirm this booking. You can cancel it below.';
test('a traveler sees on the booking that its departure is gone, and can cancel it', () =>
	environment(async ({ state, page }) => {
		const moved = { tourDateId: 'before' };
		state.rows = [
			booking('TL-GONE', moved),
			booking('TL-KEPT'),
			booking('TL-DONE', { ...moved, bookingStatus: 'REJECTED' }),
			booking('TL-PAST', { ...moved, ...past }),
			booking('TL-NONE', { ...moved, tourData: null }),
		];
		await page.show('USER', 'BookingsPanel');
		await page.settle();
		assert.deepEqual(page.texts(), [hintText]);
		const card = page.card('TL-GONE');
		const hint = page.messages()[0];
		assert.ok(card.contains(hint), 'on the booking without its departure');
		assert.ok(isBelow(page.field('Reason (3–500 characters)', card), hint), 'above the reason');
		assert.ok(isBelow(page.button('Cancel unpaid booking', card), hint), 'above the button');

		await page.choose('Reason (3–500 characters)', 'The date has changed', card);
		state.answer = () => {
			state.rows = [booking('TL-GONE', { ...moved, bookingStatus: 'CANCELLED' }), ...state.rows.slice(1)];
		};
		page.button('Cancel unpaid booking', page.card('TL-GONE')).click();
		await page.message('Saved');
	}));
test('agents and admins do not get the hint for travelers', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-GONE', { tourDateId: 'before' })];
		for (const type of ['AGENT', 'ADMIN']) {
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN' });
			await page.settle();
			assert.equal(page.cards().length, 1);
			assert.deepEqual(page.texts(), [], type);
		}
	}));
test('the hint for a missing departure is translated', () => {
	const texts = ['en', 'kr', 'uz'].map(
		(locale) => JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8'))[hintText],
	);
	assert.equal(texts[0], hintText);
	assert.ok(texts.every(Boolean));
	assert.equal(new Set(texts).size, 3);
});
const othersText = 'Other open bookings of this traveler for this departure:';
const othersReason = 'This can be intended, because travelers cannot add people to a booking.';
// The notice of a card: its text without the list, and the lines of the list.
const notice = (page, code) => {
	const alert = page.card(code).querySelector('li')?.closest('[role="alert"]');
	return alert && [alert.textContent, [...alert.querySelectorAll('li')].map((item) => item.textContent)];
};
test('agents see the other open bookings of a traveler on every request that they can confirm', () =>
	environment(async ({ state, page, until }) => {
		const paid = { _id: 'paid', bookingCode: 'PAID-ONE', numberOfPeople: 2 };
		const otherOpenBookings = [
			{ ...paid, bookingStatus: 'CONFIRMED', paymentStatus: 'PAID' },
			{ ...paid, _id: 'more', bookingCode: 'MORE', bookingStatus: 'PENDING', paymentStatus: 'UNPAID' },
		];
		state.rows = [
			booking('TL-SECOND', { otherOpenBookings }),
			booking('TL-ALONE', { otherOpenBookings: [] }),
			booking('TL-CONFIRMED', { bookingStatus: 'CONFIRMED', otherOpenBookings }),
			booking('TL-LATE', { ...past, otherOpenBookings }),
		];
		await page.show('AGENT', 'BookingsPanel');
		await page.settle();
		const lines = ['PAID-ONE · 2 people · CONFIRMED / PAID', 'MORE · 2 people · PENDING / UNPAID'];
		assert.deepEqual(notice(page, 'TL-SECOND'), [othersText + lines.join('') + othersReason, lines]);
		for (const code of ['TL-ALONE', 'TL-CONFIRMED', 'TL-LATE'])
			assert.equal(page.card(code).querySelector('[role="alert"]')?.textContent, undefined, code);
		const card = page.card('TL-SECOND');
		const alert = card.querySelector('[role="alert"]');
		assert.ok(isBelow(alert, card.querySelector('dl')), 'below the details');
		assert.ok(isBelow(page.field('Reason (3–500 characters)', card), alert), 'above the reason and the buttons');
		await page.doubleClick(page.button('Confirm and reserve seats', card));
		await until(() => page.texts().includes('Saved'), 'the answer');
		assert.equal(state.requests.length, 1, 'the notice blocks nothing');
	}));
test('the notice about another open booking follows the decision of the agent', () =>
	environment(async ({ state, page, until }) => {
		const other = (code, values) => ({ ...booking(code, values), _id: code });
		const rows = (values) => [
			booking('TL-1', { ...values, otherOpenBookings: [other('TL-2')] }),
			booking('TL-2', { otherOpenBookings: values.bookingStatus === 'REJECTED' ? [] : [other('TL-1', values)] }),
		];
		state.rows = rows({});
		await page.show('AGENT', 'BookingsPanel');
		await page.settle();
		assert.deepEqual(notice(page, 'Booking reference TL-2')[1], ['TL-1 · 2 people · PENDING / UNPAID']);
		const decide = async (values) => {
			state.answer = () => {
				state.rows = rows(values);
			};
			page.button(values.bookingStatus === 'REJECTED' ? 'Reject' : 'Confirm and reserve seats').click();
			await until(() => page.texts().includes('Saved'), 'the answer');
			await page.settle();
			return notice(page, 'Booking reference TL-2')?.[1];
		};
		assert.deepEqual(await decide({ bookingStatus: 'CONFIRMED' }), ['TL-1 · 2 people · CONFIRMED / UNPAID']);
		state.rows = rows({});
		await page.choose('Payment status', 'UNPAID');
		await until(() => page.button('Confirm and reserve seats', page.cards()[0] ?? document.body), 'pending again');
		await page.choose('Reason (3–500 characters)', 'Booked twice');
		assert.equal(await decide({ bookingStatus: 'REJECTED' }), undefined);
	}));
test('travelers and admins do not get the notice for agents', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-1', { otherOpenBookings: [booking('TL-2')] })];
		for (const type of ['USER', 'ADMIN']) {
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN' });
			await page.settle();
			assert.equal(page.cards().length, 1);
			assert.deepEqual(page.texts(), [], type);
		}
	}));
test('the list of agents asks for the other open bookings, and the notice is translated', () => {
	const query = /export const AGENT_BOOKINGS:[^`]*`([^`]*)`/.exec(
		fs.readFileSync('apollo/user/triplink.ts', 'utf8'),
	)[1];
	const fields = /otherOpenBookings {([^}]*)}/.exec(query)?.[1].trim().split(/\s+/);
	assert.deepEqual(fields, ['_id', 'bookingCode', 'numberOfPeople', 'bookingStatus', 'paymentStatus']);
	for (const text of [othersText, othersReason]) {
		const texts = ['en', 'kr', 'uz'].map(
			(locale) => JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8'))[text],
		);
		assert.equal(texts[0], text);
		assert.ok(texts.every(Boolean));
		assert.equal(new Set(texts).size, 3);
	}
});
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
const declineQuestion = 'Decline the refund for this booking? The booking will be completed and stay paid.';
test('"Cancel" in a question sends nothing and shows no message', () =>
	environment(async ({ state, page }) => {
		ignoreHint(page);
		const questions = [];
		let answer;
		window.confirm = (question) => {
			questions.push(question);
			return answer;
		};
		const cancel = async (label) => {
			answer = false;
			page.button(label).click();
			await page.settle();
			assert.deepEqual(page.texts(), []);
			// An older message goes away, because it would look like the answer.
			answer = true;
			state.offline = true;
			page.button(label).click();
			await page.message(offlineText);
			answer = false;
			state.offline = false;
			page.button(label).click();
			await page.settle();
			assert.deepEqual(page.texts(), []);
		};
		state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED' })];
		await page.show('USER', 'BookingsPanel');
		await cancel('Simulate payment');

		state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID' })];
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		await page.choose('Reason (3–500 characters)', 'A good reason');
		await cancel('Simulate refund');

		state.rows = [booking('TL-1', { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past, tourData: cancelled })];
		await page.show('ADMIN', 'BookingsPanel', { admin: true, key: 'ended' });
		await page.settle();
		await page.choose('Reason (3–500 characters)', 'A good reason');
		await cancel('Decline refund');
		assert.deepEqual(questions, [
			...Array(3).fill('Simulate payment for this booking?'),
			...Array(3).fill('Simulate refund for this booking?'),
			...Array(3).fill(declineQuestion),
		]);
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
		await work({ ...tools, send: page.send, reloads: () => reloads });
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
test('a booking of a departure that was moved says so, and the new date can be booked', () =>
	bookingForm(async ({ state, page, send, reloads }) => {
		state.answer = () => {
			state.tour = tour(3, 4, { tourAvailableDates: [departure('moved', 3), departure('second', 4)] });
			return departureMoved;
		};
		send();
		const message = await page.message(departureMoved.message);
		assert.ok(isBelow(page.button('Request booking'), message), 'above the button');
		await page.settle();
		assert.deepEqual(page.texts(), [departureMoved.message]);
		assert.equal(reloads(), 1);
		assert.deepEqual(departures(), ['', 'moved', 'second']);
		assert.equal(document.querySelector('[aria-label="Departure"]').dataset.value, '');
		assert.equal(page.button('Request booking').disabled, true);

		await page.choose('Departure', 'moved');
		state.answer = () => {};
		send();
		await page.message('TL-NEW: PENDING / UNPAID. Seats are reserved after confirmation. My bookings');
		assert.equal(state.requests.at(-1).variables.input.tourDateId, 'moved');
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
// Compare its text, not the element: describing a whole page in a failed check takes minutes.
const hint = () => document.querySelector('form li')?.closest('[role="alert"]');
test('the booking form names the open bookings of the chosen departure and still sends another one', () =>
	environment(async ({ state, page, until }) => {
		state.mine = [
			booking('TL-OPEN', { tourDateId: 'first', bookingStatus: 'CONFIRMED', paymentStatus: 'PAID' }),
			booking('TL-OLD', { tourDateId: 'first', bookingStatus: 'CANCELLED' }),
			booking('TL-OTHER', { tourDateId: 'second' }),
		];
		await page.show('USER', 'BookingForm', { tour: tour(3, 4), onChanged: async () => {} });
		await page.settle();
		assert.equal(hint()?.textContent, undefined, 'no departure is chosen');
		await page.choose('Departure', 'first');
		assert.deepEqual(
			[...hint().querySelectorAll('li')].map((item) => item.textContent),
			['TL-OPEN · 2 people · CONFIRMED / PAID'],
		);
		assert.ok(isBelow(hint(), page.field('Departure')) && isBelow(page.field('People'), hint()));
		assert.ok(hint().textContent.includes('Send another request only if you need more seats.'));
		await page.choose('Departure', 'second');
		assert.match(hint().textContent, /TL-OTHER/);
		assert.doesNotMatch(hint().textContent, /TL-OPEN/);
		page.button('Request booking').click();
		await until(() => page.texts().some((text) => text.startsWith('TL-NEW')), 'the new booking');
		assert.equal(state.requests.length, 1);
	}));
test('a new booking is not in the hint next to its own message, but in the next one', () =>
	bookingForm(async ({ state, page, until }) => {
		state.tour = tour(3, 4);
		state.answer = () => {
			state.mine = [booking('new', { tourDateId: 'first' })];
		};
		page.button('Request booking').click();
		await page.message('TL-NEW: PENDING / UNPAID. Seats are reserved after confirmation. My bookings');
		await page.settle();
		assert.equal(hint()?.textContent, undefined);
		state.answer = () => seatsGone;
		page.button('Request booking').click();
		await until(() => hint(), 'the hint');
	}));
test('the hint disappears when the chosen departure is full', () =>
	bookingForm(async ({ state, page, send, until }) => {
		state.mine = [booking('TL-OPEN', { tourDateId: 'first' })];
		window.dispatchEvent(new window.Event('focus'));
		await until(() => hint(), 'the hint');
		state.answer = () => {
			state.tour = tour(0, 4);
			return seatsGone;
		};
		send();
		await page.message(seatsGone.message);
	}));
test('a booking from another tab is in the hint when the traveler comes back or opens the form again', () =>
	bookingForm(async ({ state, page, until }) => {
		state.mine = [booking('TL-TAB', { tourDateId: 'first' })];
		await page.settle();
		assert.equal(hint()?.textContent, undefined);
		window.dispatchEvent(new window.Event('focus'));
		await until(() => hint()?.textContent.includes('TL-TAB'), 'the hint');
		state.mine = [booking('TL-LATER', { tourDateId: 'first' })];
		// Another key makes it a new form.
		await page.show('USER', 'BookingForm', { key: 'again', tour: tour(3, 4), onChanged: async () => {} });
		await page.settle();
		await page.choose('Departure', 'first');
		await until(() => hint()?.textContent.includes('TL-LATER'), 'the hint in the new form');
	}));
test('open bookings that cannot be loaded do not disturb the form, and only travelers who can book ask for them', () =>
	environment(async ({ state, page }) => {
		state.mine = { message: 'No list', extensions: { code: 'INTERNAL_SERVER_ERROR' } };
		await page.show('USER', 'BookingForm', { tour: tour(3, 4), onChanged: async () => {} });
		await page.choose('Departure', 'first');
		window.dispatchEvent(new window.Event('focus'));
		await page.settle();
		assert.deepEqual(page.texts(), []);
		page.button('Request booking').click();
		const saved = 'TL-NEW: PENDING / UNPAID. Seats are reserved after confirmation. My bookings';
		await page.message(saved);
		await page.settle();
		assert.deepEqual(page.texts(), [saved]);
		const loads = state.loaded.length;
		for (const [type, tourStatus] of [
			['USER', 'SOLD_OUT'],
			['AGENT', 'ACTIVE'],
			['ADMIN', 'ACTIVE'],
		]) {
			page.show(type, 'BookingForm', { tour: tour(3, 4, { tourStatus }), onChanged: async () => {} }).catch(() => {});
			await page.settle();
			window.dispatchEvent(new window.Event('focus'));
			await page.settle();
		}
		assert.equal(state.loaded.length, loads);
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
test('a double click on "Request booking" sends one booking, and another booking is possible afterwards', () =>
	bookingForm(async ({ state, page }) => {
		state.tour = tour(3, 4);
		for (const count of [1, 2]) {
			await page.doubleClick(page.button('Request booking'));
			await page.message('TL-NEW: PENDING / UNPAID. Seats are reserved after confirmation. My bookings');
			await page.settle();
			assert.equal(state.requests.length, count);
		}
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
			if (label !== 'Feature') {
				answer = false;
				page.button(label).click();
				await page.settle();
				assert.deepEqual(page.texts(), [], 'an older message goes away, because it would look like the answer');
				answer = true;
			}

			state.answer = () => {
				state.rows = [ownedTour('First', { ...before, ...after }), state.rows[1]];
			};
			const sent = state.requests.length;
			await page.doubleClick(page.button(label));
			assert.ok(page.card('First').contains(await page.message('Saved')));
			await page.settle();
			assert.equal(state.requests.length, sent + 1, 'a double click sends one request');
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
test('a saved tour draft shows its message on its card', () =>
	environment(async ({ state, page, until, scrolled }) => {
		const draft = {
			tourStatus: 'DRAFT',
			tourDescription: 'Two days in the old city',
			tourPrice: 100,
			tourAvailableSeats: 4,
			tourDurationDays: 2,
			tourMaxGroupSize: 4,
			tourAvailableDates: [departure('first', 4)],
			tourItinerary: [{ day: 1, title: 'Arrival', description: 'A walk in the city' }],
		};
		state.rows = [ownedTour('First tour', draft), ownedTour('Second tour', draft)];
		await page.show('AGENT', 'OwnedTours');
		page.button('Edit draft', page.card('Second tour')).click();
		await until(() => page.button('Save draft'), 'tour form');
		await page.choose('tourTitle', 'Second tour, with a new title');
		state.answer = ({ input }) => {
			state.rows = [state.rows[0], { ...state.rows[1], tourTitle: input.tourTitle }];
		};
		page.send();
		const message = await page.message('Saved');
		await page.settle();
		assert.ok(page.card('Second tour, with a new title').contains(message));
		assert.ok(scrolled.at(-2)?.element === page.card('Second tour, with a new title'), 'the title is visible as well');
		assert.deepEqual(page.texts(), ['Saved']);
	}));
test('booking statuses have readable English names', () => {
	const english = JSON.parse(fs.readFileSync('public/locales/en/common.json', 'utf8'));
	for (const status of ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'UNPAID', 'PAID', 'REFUNDED'])
		assert.equal(english[status], status[0] + status.slice(1).toLowerCase());
});

const tourCancelled = 'The tour was cancelled.';
const expired = 'Expired unpaid booking after departure.';
const adminDecides = 'The tour was cancelled. An admin decides about the refund.';
const cancelQuestion =
	'Cancel this tour? This cannot be undone. Unpaid bookings are cancelled, and paid bookings are refunded unless the trip has already begun.';
test('a cancelled tour is explained on its bookings', () =>
	environment(async ({ state, page }) => {
		const paid = { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past };
		state.rows = [
			booking('TL-TOUR', { bookingStatus: 'CANCELLED', cancellationReason: tourCancelled }),
			booking('TL-LATE', { bookingStatus: 'CANCELLED', cancellationReason: expired }),
			booking('TL-BACK', { bookingStatus: 'CANCELLED', paymentStatus: 'REFUNDED', refundReason: tourCancelled }),
			booking('TL-OWN', { bookingStatus: 'CANCELLED', cancellationReason: 'Cancel' }),
			booking('TL-PAID', { ...paid, tourData: cancelled }),
			booking('TL-OPEN', paid),
		];
		// Marks every text that goes through the translation.
		state.translate = (text) => `<${text}>`;
		for (const type of ['USER', 'AGENT', 'ADMIN']) {
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN' });
			await page.settle();
			const has = (code, text) => page.card(code).textContent.includes(text);
			assert.ok(has('TL-TOUR', `<Cancellation:> <${tourCancelled}>`));
			assert.ok(has('TL-LATE', `<Cancellation:> <${expired}>`));
			assert.ok(has('TL-BACK', `<Refund:> <${tourCancelled}>`));
			assert.ok(has('TL-OWN', '<Cancellation:> Cancel'), 'the own words of a member are not translated');
			for (const { _id } of state.rows) assert.equal(has(_id, adminDecides), _id === 'TL-PAID', `${type} ${_id}`);
		}
	}));
const showDecisions = 'Show open refund decisions';
const filters = (page) => ['Booking status', 'Payment status', 'Tour status'].map((label) => page.field(label).value);
test('an admin finds the bookings that wait for a refund decision with one button', () =>
	environment(async ({ state, page, until }) => {
		const paid = { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past };
		state.rows = [
			booking('TL-WAITING', { ...paid, tourData: cancelled }),
			booking('TL-TAKES-PLACE', paid),
			booking('TL-UNPAID', { ...paid, paymentStatus: 'UNPAID', tourData: cancelled }),
			booking('TL-COMPLETED', { ...paid, bookingStatus: 'COMPLETED', tourData: cancelled }),
		];
		const codes = () => page.cards().map((card) => /TL-[A-Z-]+/.exec(card.textContent)[0]);
		window.confirm = () => true;
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		assert.equal(codes().length, 4);
		page.button('Page 2').click();
		await page.settle();

		page.button(`${showDecisions} (1)`).click();
		await page.settle();
		assert.deepEqual(codes(), ['TL-WAITING']);
		assert.deepEqual(filters(page), ['CONFIRMED', 'PAID', 'CANCELLED']);
		assert.equal(page.button('Page 1').getAttribute('aria-current'), 'true', 'starts on the first page again');

		// The refunded booking leaves the list, and the message stays.
		await page.choose('Reason (3–500 characters)', 'A good reason');
		state.answer = () => {
			state.rows = state.rows.slice(1);
		};
		page.button('Simulate refund').click();
		await until(() => !page.cards().length, 'the refunded booking is gone');
		await until(() => page.button(showDecisions), 'no number without open decisions');
		await page.settle();
		assert.deepEqual(page.texts(), ['Saved', 'No results']);
	}));
const waiting = (code) =>
	booking(code, { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', ...past, tourData: cancelled });
const decisionsButton = (page) =>
	[...document.querySelectorAll('button')].find((button) => button.textContent.startsWith(showDecisions))?.textContent;
test('the button shows how many refund decisions are open', () =>
	environment(async ({ state, page, until }) => {
		state.rows = [waiting('TL-1'), waiting('TL-2'), waiting('TL-3'), booking('TL-4')];
		window.confirm = () => true;
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		const shows = (text) => until(() => decisionsButton(page) === text, `"${text}", not "${decisionsButton(page)}"`);
		await shows(`${showDecisions} (3)`);

		// A decision of this admin.
		await page.choose('Reason (3–500 characters)', 'A good reason', page.card('TL-1'));
		state.answer = () => {
			state.rows = [{ ...state.rows[0], bookingStatus: 'COMPLETED' }, ...state.rows.slice(1)];
		};
		page.button('Decline refund', page.card('TL-1')).click();
		await shows(`${showDecisions} (2)`);
		await page.settle();

		// A decision of another admin, noticed by a refused action.
		await page.choose('Reason (3–500 characters)', 'A good reason', page.card('TL-2'));
		state.answer = () => {
			state.rows = [state.rows[0], { ...state.rows[1], paymentStatus: 'REFUNDED' }, ...state.rows.slice(2)];
			return changed;
		};
		page.button('Simulate refund', page.card('TL-2')).click();
		await until(() => page.texts().includes(changedText), 'the refusal');
		await shows(`${showDecisions} (1)`);

		// The number and the list that the button opens are from the same moment.
		state.rows = [...state.rows, waiting('TL-5')];
		page.button(`${showDecisions} (1)`).click();
		await shows(`${showDecisions} (2)`);
	}));
test('a number that cannot be loaded does not disturb the bookings', () =>
	environment(async ({ state, page, until }) => {
		state.countFails = true;
		state.rows = [waiting('TL-1')];
		window.confirm = () => true;
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		assert.equal(decisionsButton(page), showDecisions);
		await page.choose('Reason (3–500 characters)', 'A good reason');
		page.button('Decline refund').click();
		await until(() => page.texts().includes('Saved'), 'the action is saved');
	}));
test('travelers and agents do not ask for the number of open decisions', () =>
	environment(async ({ state, page }) => {
		state.rows = [waiting('TL-1')];
		for (const type of ['USER', 'AGENT']) {
			await page.show(type, 'BookingsPanel');
			await page.settle();
		}
		assert.ok(!state.loaded.includes('ADMIN_OPEN_DECISIONS'));
	}));
test('an admin declines a refund with a reason that everyone then sees', () =>
	environment(async ({ state, page, until }) => {
		const paid = { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', tourData: cancelled };
		state.rows = [
			booking('TL-ENDED', { ...paid, ...past }),
			booking('TL-RUNNING', { ...paid, selectedDate: day(-1), selectedEndDate: day(1) }),
		];
		window.confirm = () => true;
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		const [ended, running] = [page.card('TL-ENDED'), page.card('TL-RUNNING')];
		assert.ok(page.button('Simulate refund', running) && !page.button('Decline refund', running));
		assert.ok(page.button('Simulate refund', ended));
		await page.choose('Reason (3–500 characters)', '  no  ', ended);
		assert.ok(page.button('Decline refund', ended).disabled, 'the reason is too short');
		await page.choose('Reason (3–500 characters)', '  It took place  ', ended);

		state.answer = () => {
			state.rows = [
				booking('TL-ENDED', { ...paid, ...past, bookingStatus: 'COMPLETED', refundDeclineReason: 'It took place' }),
			];
		};
		page.button('Decline refund', ended).click();
		await until(() => page.card('TL-ENDED').textContent.includes('Refund declined: It took place'), 'the reason');
		assert.deepEqual(state.requests, [
			{
				operationName: 'ADMIN_DECLINE_REFUND',
				variables: { input: { bookingId: 'TL-ENDED', declineReason: 'It took place' } },
			},
		]);
		await page.settle();
		assert.ok(!page.button('Decline refund') && page.button('Simulate refund'), 'a later refund stays possible');

		state.translate = (text) => `<${text}>`;
		for (const type of ['USER', 'AGENT', 'ADMIN']) {
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN' });
			await page.settle();
			const { textContent } = page.card('TL-ENDED');
			assert.ok(textContent.includes('<Refund declined:> It took place'), type);
			assert.ok(!textContent.includes(adminDecides), type);
		}

		// After a later refund only the refund is shown.
		state.rows = [{ ...state.rows[0], paymentStatus: 'REFUNDED', refundReason: 'Goodwill', refundReference: 'REF-1' }];
		for (const type of ['USER', 'AGENT', 'ADMIN']) {
			await page.show(type, 'BookingsPanel', { admin: type === 'ADMIN', key: `${type} refunded` });
			await page.settle();
			const { textContent } = page.card('TL-ENDED');
			assert.ok(textContent.includes('<Refund:> Goodwill') && !textContent.includes('Refund declined'), type);
		}
	}));
test('only an admin can filter bookings by the status of the tour', () =>
	environment(async ({ state, page }) => {
		state.rows = [booking('TL-1', { tourData: cancelled }), booking('TL-2')];
		for (const type of ['USER', 'AGENT']) {
			await page.show(type, 'BookingsPanel');
			await page.settle();
			assert.ok(page.card('TL-1') && page.card('TL-2'), type);
			assert.ok(!page.field('Tour status') && !page.button(showDecisions), type);
		}
		await page.show('ADMIN', 'BookingsPanel', { admin: true });
		await page.settle();
		const options = [...page.field('Tour status').querySelectorAll('option')].map(({ value }) => value);
		assert.deepEqual(options, ['', 'DRAFT', 'PENDING', 'ACTIVE', 'SOLD_OUT', 'COMPLETED', 'CANCELLED']);
		page.button('Page 2').click();
		await page.settle();
		await page.choose('Tour status', 'CANCELLED');
		await page.settle();
		assert.ok(page.card('TL-1') && !page.card('TL-2'));
		assert.equal(page.button('Page 1').getAttribute('aria-current'), 'true', 'starts on the first page again');

		// Every filter keeps the choices of the others.
		await page.choose('Booking status', 'PENDING');
		await page.choose('Payment status', 'UNPAID');
		assert.deepEqual(filters(page), ['PENDING', 'UNPAID', 'CANCELLED']);
		await page.choose('Tour status', 'ACTIVE');
		await page.settle();
		assert.deepEqual(filters(page), ['PENDING', 'UNPAID', 'ACTIVE']);
		assert.ok(!page.card('TL-1') && page.card('TL-2'));
	}));
const declineTexts = ['Decline refund', 'Refund declined:', declineQuestion];
test('the texts about cancelled tours exist in every language', () => {
	const [english, ...others] = ['en', 'kr', 'uz'].map((locale) =>
		JSON.parse(fs.readFileSync(`public/locales/${locale}/common.json`, 'utf8')),
	);
	for (const text of [
		tourCancelled,
		expired,
		adminDecides,
		cancelQuestion,
		'Tour status',
		showDecisions,
		...declineTexts,
	]) {
		assert.equal(english[text], text);
		for (const words of others) assert.ok(words[text] && words[text] !== text, text);
	}
});
for (const [type, label] of [
	['AGENT', 'Cancel tour'],
	['ADMIN', 'CANCELLED'],
])
	test(`${type} reads what happens to the bookings before a tour is cancelled`, () =>
		environment(async ({ state, page }) => {
			state.rows = [ownedTour('First')];
			const asked = [];
			window.confirm = (question) => asked.push(question) && false;
			await page.show(type, 'OwnedTours', { admin: type === 'ADMIN' });
			page.button(label).click();
			await page.settle();
			assert.deepEqual(asked, [cancelQuestion]);
			assert.equal(state.requests.length, 0);
		}));
