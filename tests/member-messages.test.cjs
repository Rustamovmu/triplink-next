const test = require('node:test');
const assert = require('node:assert/strict');
const { messagePage, isBelow, offlineText } = require('./helpers/message-page.cjs');

const gone = { message: 'No data is found!', extensions: { code: 'NOT_FOUND' } };
const goneText = 'This record is unavailable.';
const changed = { message: 'Update failed!', extensions: { code: 'CONFLICT' } };
const changedText = 'This record changed. Refresh and try again.';
const outdatedText = 'The role or status of this member has changed. Check the current values and save again.';
const outdatedEntry = {
	message: 'This entry has changed. Load the current version and try again.',
	extensions: { code: 'CONFLICT' },
};
const outdatedEntryText =
	'This entry has changed since you opened it. Copy your text, close this window and open the entry again.';
const refused = { message: 'Not Allowed Request!', extensions: { code: 'BAD_REQUEST' } };
const refusedText = 'This action is not available right now. Refresh the page and try again.';
const copyFailure = 'Could not copy the member ID. Allow clipboard access in your browser and try again.';
const environment = messagePage({
	files: ['Members', 'Profiles', 'AdminMembers', '../admin/cs/HelpCenterManager'],
	queries: ['FOLLOWERS', 'FOLLOWINGS', 'AGENTS', 'MEMBER', 'FAVORITES', 'ADMIN_MEMBERS', 'ADMIN_HELP_ENTRIES'],
	mutations: [
		'FOLLOW_TOGGLE',
		'MEMBER_LIKE',
		'FAVORITE_TOGGLE',
		'ADMIN_MEMBER_UPDATE',
		'CREATE_HELP_ENTRY',
		'UPDATE_HELP_ENTRY',
		'REMOVE_HELP_ENTRY',
	],
	// Lists have real pages, from 1 up, and totals. A search only uses fields that the records have.
	find: (name, { input }, { rows, member }) => {
		if (name === 'MEMBER') return member;
		if (input.page < 1) return refused;
		const found = rows.filter((row) =>
			Object.entries(input.search ?? {}).every(([key, value]) => !(key in row) || row[key] === value),
		);
		const start = (input.page - 1) * input.limit;
		return {
			list: found.slice(start, start + input.limit),
			metaCounter: found.length ? [{ total: found.length }] : [],
		};
	},
});
const id = (name) => Buffer.from(name.padEnd(12)).toString('hex');
const person = (name, values) => ({
	_id: id(name),
	memberType: 'AGENT',
	memberStatus: 'ACTIVE',
	memberNick: name,
	memberFullname: null,
	memberImage: '',
	memberCountry: null,
	memberDesc: null,
	memberTours: 0,
	memberReviews: 0,
	memberFollowers: 0,
	memberFollowings: 0,
	memberLikes: 0,
	isFollowing: false,
	createdAt: '2026-10-10T12:00:00Z',
	updatedAt: '2026-10-10T12:00:00Z',
	...values,
});
const follow = (name, values) => ({ _id: id(`f ${name}`), memberData: person(name), isFollowing: false, ...values });
const entry = (name, values) => ({
	_id: id(name),
	noticeCategory: 'FAQ',
	noticeStatus: 'ACTIVE',
	faqTopic: 'OTHER',
	noticeTitle: name,
	noticeContent: 'An answer',
	createdAt: '2026-10-10T12:00:00Z',
	updatedAt: '2026-10-10T12:00:00Z',
	...values,
});
const many = (count, create, name, values) =>
	[...Array(count).keys()].map((index) => create(`${name} ${index + 1}`, values));
// Looks at the page after every change. The returned function stops this and tells whether the check was ever true.
const watch = (check) => {
	let seen = false;
	const observer = new window.MutationObserver(() => (seen ||= Boolean(check())));
	observer.observe(document.body, { childList: true, subtree: true, characterData: true });
	return () => {
		observer.disconnect();
		return seen;
	};
};
const isPage = (page, number) => page.button(`Page ${number}`)?.getAttribute('aria-current') === 'true';
const openPage = async ({ page, until }, number, cards) => {
	page.button(`Page ${number}`).click();
	await until(() => page.cards().length === cards && !document.querySelector('progress'), `page ${number}`);
};
// The card first, then the message: both are visible when the card fits on the screen.
const assertWholeCard = (scrolled, card) => {
	assert.ok(scrolled.at(-2)?.element === card, 'the whole card is scrolled into view');
	assert.equal(scrolled.at(-2).block, 'nearest');
};

for (const following of [false, true])
	test(`the ${following ? 'following' : 'follower'} list shows the message on the card that was used`, () =>
		environment(async ({ state, page }) => {
			const rows = (isFollowing) => [follow('First'), follow('Second', { isFollowing })];
			state.rows = rows(false);
			await page.show('USER', 'Follows', { memberId: id('Owner'), following });
			const card = page.card('Second');
			const lost = watch(() => !document.contains(card));
			for (const [press, next, followed, text] of [
				['Follow', 'Unfollow', true, 'Member followed'],
				['Unfollow', 'Follow', false, 'Member unfollowed'],
			]) {
				state.offline = true;
				page.button(press, card).click();
				const failure = await page.message(offlineText);
				assert.ok(card.contains(failure), 'on the card');
				assert.ok(isBelow(failure, page.button(press, card)), 'below the button');

				state.offline = false;
				state.answer = () => {
					state.rows = rows(followed);
					return { followed };
				};
				await page.doubleClick(page.button(press, card)); // A second request would undo the first.
				const message = await page.message(text);
				await page.settle();
				assert.deepEqual(page.texts(), [text]);
				assert.ok(card.contains(message), 'on the card');
				assert.ok(isBelow(message, page.button(next, card)), 'below the button');
			}
			assert.equal(lost(), false, 'the list stays during every reload');
			assert.equal(state.requests.length, 2);
		}));
for (const [component, props, rows, press, answer, text] of [
	['Follows', { memberId: id('Owner') }, [follow('Second')], 'Follow', { followed: false }, 'Member unfollowed'],
	['AgentDirectory', {}, [person('Second')], 'Follow', { followed: false }, 'Agent unfollowed'],
	[
		'FavoriteButton',
		{ tourId: 'tour', onChanged: async () => {} },
		[],
		'Save tour',
		{ favorited: false },
		'Removed from favorites',
	],
])
	test(`${component} says what the server did when the page was out of date`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = rows;
			await page.show('USER', component, props);
			await until(() => page.button(press)?.disabled === false, press);
			state.answer = () => answer;
			page.button(press).click();
			await page.message(text);
		}));
test('a person who became unavailable has no card, so the reason is above the list', () =>
	environment(async ({ state, page }) => {
		state.rows = [follow('First'), follow('Second')];
		await page.show('USER', 'Follows', { memberId: id('Owner') });
		state.answer = () => {
			state.rows = [state.rows[0], { ...state.rows[1], memberData: null }];
			return gone;
		};
		page.button('Follow', page.card('Second')).click();
		const message = await page.message(goneText);
		await page.settle();
		assert.deepEqual(page.texts(), [goneText]);
		assert.equal(page.cards().length, 1);
		assert.match(document.body.textContent, /Unavailable member/);
		assert.ok(isBelow(page.card('First'), message), 'above the list');
	}));
test('unfollowing the last person of a page goes back one page and keeps the message', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		state.rows = many(13, follow, 'Person', { isFollowing: true });
		await page.show('USER', 'Follows', { memberId: 'member', following: true });
		await openPage(site, 2, 1);
		const empty = watch(() => document.body.textContent.includes('Not following anyone yet.'));
		state.answer = () => {
			state.rows = state.rows.slice(0, 12);
			return { followed: false };
		};
		page.button('Unfollow').click();
		await until(() => page.cards().length === 12, 'the first page');
		await page.settle();
		assert.deepEqual(page.texts(), ['Member unfollowed']);
		assert.ok(isBelow(page.cards()[0], await page.message('Member unfollowed')), 'above the list');
		assert.equal(empty(), false, 'the list never looks empty');
	}));

test('the message on the agents page stays with the agent when following moves the card', () =>
	environment(async ({ state, page, scrolled }) => {
		state.rows = [person('First', { memberFollowers: 5 }), person('Second', { memberFollowers: 5 })];
		await page.show('USER', 'AgentDirectory');
		state.offline = true;
		page.button('Follow', page.card('Second')).click();
		const failure = await page.message(offlineText);
		assert.ok(page.card('Second').contains(failure), 'on the card');
		assert.ok(isBelow(failure, page.button('Follow', page.card('Second'))), 'below the button');
		assertWholeCard(scrolled, page.card('Second'));

		// The list starts with the agent who has the most followers.
		state.offline = false;
		state.answer = () => {
			state.rows = [person('Second', { memberFollowers: 6, isFollowing: true }), state.rows[0]];
			return { followed: true };
		};
		page.button('Follow', page.card('Second')).click();
		await page.message('Agent followed');
		await page.settle();
		const [card] = page.cards();
		assert.match(card.textContent, /Second/, 'the card is the first one now');
		assert.ok(card.contains(await page.message('Agent followed')), 'on the card');
		assert.ok(isBelow(page.messages()[0], page.button('Unfollow', card)), 'below the button');
		assertWholeCard(scrolled, card);
	}));
test('the message is above the agents when the agent moves to another page', () =>
	environment(async ({ state, page }) => {
		state.rows = [person('Second', { isFollowing: true }), ...many(12, person, 'Agent')];
		await page.show('USER', 'AgentDirectory');
		state.answer = () => {
			state.rows = [...state.rows.slice(1), person('Second')];
			return { followed: false };
		};
		page.button('Unfollow').click();
		const message = await page.message('Agent unfollowed');
		await page.settle();
		assert.ok(!page.card('Second'));
		assert.ok(isBelow(page.cards()[0], message));
		assert.deepEqual(page.texts(), ['Agent unfollowed']);
	}));
test('a refused follow on the agents page loads the current agents', () =>
	environment(async ({ state, page }) => {
		state.rows = [person('First'), person('Second')];
		await page.show('USER', 'AgentDirectory');
		state.answer = () => {
			state.rows = [state.rows[0]];
			return gone;
		};
		page.button('Follow', page.card('Second')).click();
		const message = await page.message(goneText);
		await page.settle();
		assert.equal(page.cards().length, 1);
		assert.ok(isBelow(page.card('First'), message), 'above the list');
	}));

for (const [pathname, likeText, after] of [
	['/agent/detail', 'Like / unlike', '.triplink-profile__bio'],
	['/member', 'Toggle like', '#profile-articles'],
])
	test(`${pathname} explains a failed follow or like right below the two buttons, one at a time`, () =>
		environment(async ({ state, page }) => {
			state.rows = [];
			state.member = person('Owner', { memberDesc: 'A guide in the mountains' });
			state.address = { memberId: state.member._id };
			state.pathname = pathname;
			await page.show('USER', 'MemberProfile');
			await page.settle();
			const assertPlace = (message) => {
				assert.ok(isBelow(message, page.button(likeText)), 'below the buttons');
				assert.ok(isBelow(document.querySelector(after), message), 'above everything else');
			};
			for (const [press, other] of [
				['Follow', likeText],
				[likeText, 'Follow'],
			]) {
				state.offline = true;
				page.button(press).click();
				assertPlace(await page.message(offlineText));
				state.offline = false;
				state.answer = () => ({ followed: true });
				page.button(other).click();
				await page.settle();
				assert.deepEqual(page.texts(), [], 'an old reason does not stay, and a success only changes the page');
			}

			// Both can run at the same time.
			const two = watch(() => page.messages().length > 1);
			state.offline = true;
			page.button('Follow').click();
			page.button(likeText).click();
			assertPlace(await page.message(offlineText));
			await page.settle();
			assert.deepEqual(page.texts(), [offlineText]);
			assert.equal(two(), false);

			// The profile was changed by someone else.
			state.offline = false;
			for (const [press, likes, error, text] of [
				['Follow', 41, changed, changedText],
				[likeText, 42, refused, refusedText],
			]) {
				state.answer = () => {
					state.member = { ...state.member, memberLikes: likes };
					return error;
				};
				page.button(press).click();
				assertPlace(await page.message(text));
				await page.settle();
				assert.match(document.body.textContent, new RegExp(likes), 'the current profile is loaded');
				assert.deepEqual(page.texts(), [text]);
			}
		}));

const openFavorite = async ({ state, page, until }, onChanged = async () => {}) => {
	state.rows = [];
	await page.show('USER', 'FavoriteButton', { tourId: 'tour', onChanged });
	await until(() => page.button('Save tour')?.disabled === false, 'the button');
};
test('the favorite button says below itself what happened', () =>
	environment(async (site) => {
		const { state, page } = site;
		let reloads = 0;
		await openFavorite(site, async () => reloads++);
		for (const [press, next, favorited, text] of [
			['Save tour', 'Remove favorite', true, 'Added to favorites'],
			['Remove favorite', 'Save tour', false, 'Removed from favorites'],
		]) {
			state.offline = true;
			page.button(press).click();
			assert.ok(isBelow(await page.message(offlineText), page.button(press)));
			state.offline = false;
			state.answer = () => ({ favorited });
			await page.doubleClick(page.button(press)); // A second request would undo the first.
			assert.ok(isBelow(await page.message(text), page.button(next)));
		}
		assert.equal(reloads, 2, 'the tour shows its new number of favorites');
		assert.equal(state.requests.length, 2);
	}));
test('a refused favorite loads the tour and the favorites again', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		let reloads = 0;
		await openFavorite(site, async () => reloads++);
		// The tour was saved in another tab.
		state.answer = () => {
			state.rows = [{ _id: 'tour' }];
			return changed;
		};
		page.button('Save tour').click();
		await page.message(changedText);
		await until(() => page.button('Remove favorite')?.disabled === false, 'the current state');
		assert.deepEqual(page.texts(), [changedText]);
		assert.equal(reloads, 1);
	}));
test('favorites that cannot be loaded are explained in the language of the page until "Retry" works', () =>
	environment(async ({ state, page, until }) => {
		state.rows = [{ _id: 'tour' }];
		state.offline = true;
		await page.show('USER', 'FavoriteButton', { tourId: 'tour', onChanged: async () => {} });
		await until(() => page.texts().length, 'the reason');
		assert.deepEqual(page.texts(), [offlineText]);
		assert.ok(isBelow(page.messages()[0], page.button('Save tour')), 'below the button');
		assert.equal(page.button('Save tour').disabled, true);
		state.offline = false;
		page.button('Retry').click();
		await until(() => page.button('Remove favorite')?.disabled === false, 'the button');
		assert.deepEqual(page.texts(), []);
	}));

const row = (name) => [...document.querySelectorAll('tbody tr')].find((item) => item.textContent.includes(name));
const openEditor = async ({ page, until }, name) => {
	page.button('Edit member', row(name)).click();
	await until(() => page.button('Save member'), 'the editor');
	return page.cards()[0];
};
test('"Save member" shows its message below the button, and the table stays', () =>
	environment(async (site) => {
		const { state, page } = site;
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		const table = document.querySelector('table');
		const lost = watch(() => !document.contains(table));
		await openEditor(site, 'Second');
		await page.choose('Status', 'BLOCK', page.cards()[0]);
		state.offline = true;
		page.button('Save member').click();
		const failure = await page.message(offlineText);
		assert.ok(page.cards()[0].contains(failure), 'in the editor');
		assert.ok(isBelow(failure, page.button('Save member')), 'below the button');
		assert.equal(page.field('Status', page.cards()[0]).value, 'BLOCK', 'the choice stays after a failure');

		state.offline = false;
		state.answer = ({ input: { memberId, ...input } }) => {
			assert.equal(memberId, id('Second'));
			state.rows = [state.rows[0], { ...state.rows[1], ...input, updatedAt: '2026-10-11T12:00:00Z' }];
		};
		page.button('Save member').click();
		const message = await page.message('Saved');
		await page.settle();
		assert.deepEqual(page.texts(), ['Saved']);
		assert.ok(page.cards()[0].contains(message), 'in the editor');
		assert.ok(isBelow(message, page.button('Save member')), 'below the button');
		assert.match(row('Second').textContent, /Blocked/);
		assert.equal(page.button('Save member').disabled, true, 'there is nothing left to save');
		assert.equal(lost(), false);
	}));
test('a refused "Save member" loads the current members and keeps the reason in the editor', () =>
	environment(async (site) => {
		const { state, page } = site;
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		await page.choose('Status', 'BLOCK', await openEditor(site, 'Second'));
		// Another admin was faster.
		state.answer = () => {
			state.rows = [state.rows[0], { ...state.rows[1], memberStatus: 'SUSPENDED', updatedAt: '2026-10-11T12:00:00Z' }];
			return changed;
		};
		page.button('Save member').click();
		const message = await page.message(changedText);
		await page.settle();
		assert.ok(page.cards()[0].contains(message));
		assert.match(row('Second').textContent, /SUSPENDED/);
		assert.equal(page.field('Status', page.cards()[0]).value, 'SUSPENDED');
	}));
test('"Save member" sends only what was changed, and what the admin saw', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		state.rows = [person('Second', { memberStatus: 'DELETE' })];
		await page.show('ADMIN', 'AdminMembers');
		const editor = await openEditor(site, 'Second');
		const save = async (count) => {
			page.button('Save member').click();
			await until(() => state.requests.length === count, 'the request');
			await page.message('Saved');
			await page.settle();
			return state.requests.at(-1).variables.input;
		};
		const seen = { expectedMemberType: 'AGENT', expectedMemberStatus: 'DELETE' };
		// The status is not sent again, because the API would store a new deletion date.
		await page.choose('Nickname', 'renamed');
		assert.deepEqual(await save(1), { memberId: id('Second'), memberNick: 'renamed' });
		await page.choose('Nickname', 'Second');
		await page.choose('Role', 'USER', editor);
		assert.deepEqual(await save(2), { memberId: id('Second'), memberType: 'USER', ...seen });
		await page.choose('Status', 'ACTIVE', editor);
		await page.choose('Nickname', 'restored');
		assert.deepEqual(await save(3), {
			memberId: id('Second'),
			memberNick: 'restored',
			memberType: 'USER',
			memberStatus: 'ACTIVE',
			...seen,
		});
	}));
test('a change of another admin is not undone, and the reason stays with the current values', () =>
	environment(async (site) => {
		const { state, page } = site;
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		await page.choose('Role', 'USER', await openEditor(site, 'Second'));
		// Another admin blocks the member. From now on this answers like the API.
		state.rows = [state.rows[0], { ...state.rows[1], memberStatus: 'BLOCK', updatedAt: '2026-10-11T12:00:00Z' }];
		state.answer = ({ input: { memberId, expectedMemberType, expectedMemberStatus, ...input } }) => {
			const member = state.rows[1];
			if (expectedMemberType !== member.memberType || expectedMemberStatus !== member.memberStatus)
				return { message: outdatedText, extensions: { code: 'CONFLICT' } };
			state.rows = [state.rows[0], { ...member, ...input, updatedAt: '2026-10-12T12:00:00Z' }];
		};
		page.button('Save member').click();
		const reason = await page.message(outdatedText);
		await page.settle();
		assert.ok(page.cards()[0].contains(reason), 'in the editor');
		assert.ok(isBelow(reason, page.button('Save member')), 'below the button');
		assert.equal(page.field('Status', page.cards()[0]).value, 'BLOCK');
		assert.equal(page.field('Role', page.cards()[0]).value, 'AGENT');
		assert.equal(page.button('Save member').disabled, true, 'nothing is changed yet');
		// The admin has seen the block now.
		await page.choose('Role', 'USER', page.cards()[0]);
		page.button('Save member').click();
		await page.message('Saved');
		assert.equal(state.rows[1].memberType, 'USER');
		assert.equal(state.rows[1].memberStatus, 'BLOCK');
	}));
test('"Copy ID" during a save does not take the message to another member', () =>
	environment(async (site) => {
		const { state, page } = site;
		window.navigator.clipboard = { writeText: async () => {} };
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		await page.choose('Status', 'BLOCK', await openEditor(site, 'Second'));
		page.button('Save member').click();
		await new Promise((resolve) => setTimeout(resolve));
		page.button('Copy ID', row('First')).click();
		assert.ok(page.cards()[0].contains(await page.message('Saved')), 'in the editor');
	}));
test('a member who leaves the filtered table has the message above it', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		await page.choose('Status', 'ACTIVE');
		await until(() => row('Second'), 'the filtered table');
		await page.choose('Status', 'BLOCK', await openEditor(site, 'Second'));
		state.answer = ({ input }) => {
			state.rows = [state.rows[0], { ...state.rows[1], memberStatus: input.memberStatus }];
		};
		page.button('Save member').click();
		const message = await page.message('Saved');
		await page.settle();
		assert.ok(!row('Second'));
		assert.ok(isBelow(document.querySelector('table'), message));
	}));
test('"Save member" accepts the nicknames that the API accepts and sends only a changed one', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		const old = 'an.older-name-with-more-than-30-characters';
		state.rows = [person('Second', { memberNick: old })];
		await page.show('ADMIN', 'AdminMembers');
		await openEditor(site, old);
		const save = () => page.button('Save member');
		assert.equal(page.field('Nickname').maxLength, old.length);
		assert.equal(save().disabled, true, 'nothing was changed');
		await page.choose('Status', 'BLOCK', page.cards()[0]);
		assert.equal(save().disabled, false, 'the old nickname can stay');
		// Someone gives the member a new name while this editor is open.
		state.answer = ({ input }) => {
			state.rows = [person('Second', { memberNick: 'renamed', ...input, updatedAt: '2026-10-11T12:00:00Z' })];
		};
		save().click();
		await page.message('Saved');
		assert.deepEqual(state.requests[0].variables, {
			input: {
				memberId: id('Second'),
				memberStatus: 'BLOCK',
				expectedMemberType: 'AGENT',
				expectedMemberStatus: 'ACTIVE',
			},
		});
		await page.settle();
		assert.equal(page.field('Nickname').value, 'renamed');
		assert.equal(page.field('Nickname').maxLength, 30);
		for (const [nick, valid] of [
			['ab', false],
			[' ab ', false],
			['abc', true],
			['a'.repeat(30), true],
			['a'.repeat(31), false],
		]) {
			await page.choose('Nickname', nick);
			assert.equal(save().disabled, !valid, `"${nick}"`);
		}
		await page.choose('Nickname', ' a-new-name-with-25-letters ');
		save().click();
		await until(() => state.requests.length === 2, 'the second request');
		await page.message('Saved');
		assert.equal(state.requests[1].variables.input.memberNick, 'a-new-name-with-25-letters');
	}));
test('"Copy ID" shows its message below the same member, also when the browser refuses', () =>
	environment(async ({ state, page }) => {
		state.rows = [person('First'), person('Second')];
		await page.show('ADMIN', 'AdminMembers');
		const copied = [];
		const working = { writeText: async (value) => void copied.push(value) };
		const denied = {
			writeText: async () => {
				throw new Error("Failed to execute 'writeText' on 'Clipboard': Write permission denied.");
			},
		};
		for (const [clipboard, text] of [
			[working, 'Member ID copied'],
			[denied, copyFailure],
			[working, 'Member ID copied'],
			// A page without HTTPS has no clipboard.
			[undefined, copyFailure],
		]) {
			window.navigator.clipboard = clipboard;
			page.button('Copy ID', row('First')).click();
			const message = await page.message(text);
			assert.ok(isBelow(message, page.button('Copy ID', row('First'))), 'below the button');
			assert.ok(isBelow(row('Second'), message), 'above the next member');
		}
		assert.deepEqual(copied, [id('First'), id('First')]);
		assert.equal(state.loaded.length, 1, 'nothing is loaded again');
	}));
test('a failed refresh of the members is explained once', () =>
	environment(async ({ state, page, until }) => {
		window.navigator.clipboard = { writeText: async () => {} };
		state.rows = [person('First')];
		await page.show('ADMIN', 'AdminMembers');
		page.button('Copy ID').click();
		await page.message('Member ID copied');
		state.offline = true;
		page.button('Refresh').click();
		await until(() => page.texts().includes(offlineText), 'the reason');
		await page.settle();
		assert.deepEqual(page.texts(), [offlineText]);
		state.offline = false;
		page.button('Retry').click();
		await until(() => row('First'), 'the table');
		assert.deepEqual(page.texts(), []);
	}));

const dialog = () => document.querySelector('[role="dialog"]');
const openHelp = async (site, kind, count, values) => {
	site.state.rows = many(count, entry, 'Entry', { noticeCategory: kind, ...values });
	await site.page.show('ADMIN', 'HelpCenterManager', { kind });
};
const openWindow = async ({ page, until }, press, within) => {
	page.button(press, within).click();
	await until(dialog, 'the window');
};
for (const [kind, press, start, end] of [
	['FAQ', 'Create FAQ', 1, 2],
	['NOTICE', 'Create notice', 2, 1],
])
	test(`a new ${kind} is saved in the window and shown with its message on page ${end}`, () =>
		environment(async (site) => {
			const { state, page, until, scrolled } = site;
			await openHelp(site, kind, 13);
			if (start === 2) await openPage(site, 2, 1);
			await openWindow(site, press);
			assert.deepEqual(page.texts(), []);
			await page.choose('Title', 'A new entry');
			await page.choose('Content', 'New words');
			state.offline = true;
			page.send();
			const failure = await page.message(offlineText);
			assert.ok(isBelow(failure, page.field('Content', dialog())), 'below the fields');
			assert.ok(isBelow(page.button('Save', dialog()), failure), 'above the buttons');
			assert.equal(page.field('Title').value, 'A new entry', 'the text stays after a failure');

			// FAQs start with the oldest entry, notices with the newest.
			state.offline = false;
			state.answer = ({ input }) => {
				assert.ok(!('expectedUpdatedAt' in input), 'only for edits');
				const created = entry('A new entry', input);
				state.rows = kind === 'FAQ' ? [...state.rows, created] : [created, ...state.rows];
				return created;
			};
			const elsewhere = watch(() => page.messages().some((message) => !message.closest('article')));
			page.send();
			await until(() => page.card('A new entry'), 'the new entry');
			const message = await page.message('Saved');
			await page.settle();
			assert.ok(!dialog(), 'the window is closed');
			assert.ok(isPage(page, end));
			assert.ok(page.card('A new entry').contains(message), 'on the new entry');
			assert.deepEqual(page.texts(), ['Saved']);
			assertWholeCard(scrolled, page.card('A new entry'));
			assert.equal(elsewhere(), false, 'the message does not jump');
		}));
test('a new entry that the filter hides has its message above the empty list', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		await openHelp(site, 'FAQ', 2, { noticeStatus: 'HOLD' });
		await page.choose('Publication status', 'ACTIVE');
		await until(() => page.texts().includes('No results'), 'the filtered list');
		await openWindow(site, 'Create FAQ');
		await page.choose('Title', 'A new entry');
		await page.choose('Content', 'New words');
		state.answer = ({ input }) => {
			const created = entry('A new entry', input);
			state.rows = [...state.rows, created];
			return created;
		};
		page.send();
		await until(() => page.texts().includes('Saved'), 'the message');
		await page.settle();
		assert.deepEqual(page.texts(), ['Saved', 'No results']);
	}));
test('the window for editing never opens with an old message, and "Saved" is on the entry', () =>
	environment(async (site) => {
		const { state, page, until, scrolled } = site;
		await openHelp(site, 'FAQ', 14);
		await openPage(site, 2, 2);
		const card = page.card('Entry 14');
		await openWindow(site, 'Edit', card);
		state.offline = true;
		page.send();
		assert.ok(dialog().contains(await page.message(offlineText)));
		page.button('Cancel', dialog()).click();
		await until(() => !dialog(), 'the closed window');
		assert.deepEqual(page.texts(), [], 'only in the window');
		page.button('Unpublish', card).click();
		await page.message(offlineText);
		await openWindow(site, 'Edit', card);
		await page.settle();
		assert.deepEqual(page.texts(), []);

		state.offline = false;
		await page.choose('Title', 'Entry 14, changed');
		state.answer = ({ input: { entryId, ...input } }) => {
			assert.equal(entryId, id('Entry 14'));
			const edited = { ...state.rows[13], ...input };
			state.rows = [...state.rows.slice(0, 13), edited];
			return edited;
		};
		page.send();
		await until(() => page.card('Entry 14, changed'), 'the changed entry');
		const message = await page.message('Saved');
		await page.settle();
		assert.ok(!dialog());
		assert.ok(page.card('Entry 14, changed').contains(message));
		assertWholeCard(scrolled, page.card('Entry 14, changed'));
		assert.ok(isPage(page, 2), 'the page stays');
	}));
test('an edit does not replace the text of another admin, and the typed text stays in the window', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		await openHelp(site, 'FAQ', 2);
		await openWindow(site, 'Edit', page.card('Entry 2'));
		await page.choose('Title', 'My question');
		await page.choose('Content', 'My answer');
		// Another admin changes the entry and takes it offline. From now on this answers like the API.
		const [first, second] = state.rows;
		const theirs = { noticeTitle: 'Their question', noticeContent: 'Their answer', noticeStatus: 'HOLD' };
		state.rows = [first, { ...second, ...theirs, updatedAt: '2026-10-11T12:00:00Z' }];
		state.answer = ({ input: { entryId, expectedUpdatedAt, ...input } }) => {
			assert.equal(entryId, second._id);
			if (expectedUpdatedAt !== state.rows[1].updatedAt) return outdatedEntry;
			state.rows = [first, { ...state.rows[1], ...input, updatedAt: '2026-10-12T12:00:00Z' }];
			return state.rows[1];
		};
		for (const attempt of [1, 2]) {
			page.send();
			await until(() => state.requests.length === attempt, 'the request');
			const reason = await page.message(outdatedEntryText);
			await page.settle();
			assert.ok(isBelow(reason, page.field('Content', dialog())), 'below the fields');
			assert.ok(isBelow(page.button('Save', dialog()), reason), 'above the buttons');
			assert.equal(page.field('Title').value, 'My question');
			assert.equal(page.field('Content').value, 'My answer');
			assert.ok(page.card('Their question'), 'the list shows the current entry');
			assert.equal(state.rows[1].noticeContent, 'Their answer', 'also a second try replaces nothing');
		}
		page.button('Cancel', dialog()).click();
		await until(() => !dialog(), 'the closed window');
		await openWindow(site, 'Edit', page.card('Their question'));
		assert.deepEqual(page.texts(), []);
		assert.equal(page.field('Content').value, 'Their answer');
		await page.choose('Content', 'Both answers');
		page.send();
		await page.message('Saved');
		assert.deepEqual(state.requests[2].variables.input, {
			entryId: second._id,
			...theirs,
			noticeContent: 'Both answers',
			faqTopic: 'OTHER',
			expectedUpdatedAt: '2026-10-11T12:00:00Z',
		});
	}));
test('an entry that was deleted during an edit leaves the list, and the typed text stays', () =>
	environment(async (site) => {
		const { state, page } = site;
		await openHelp(site, 'NOTICE', 2);
		await openWindow(site, 'Edit', page.card('Entry 2'));
		await page.choose('Content', 'My words');
		state.rows = [state.rows[0]];
		state.answer = () => gone;
		page.send();
		assert.ok(dialog().contains(await page.message(goneText)));
		await page.settle();
		assert.equal(page.field('Content').value, 'My words');
		assert.ok(!page.card('Entry 2'));
		assert.deepEqual(page.texts(), [goneText]);
	}));
test('"Publish" and "Unpublish" show their message on the entry without leaving the page', () =>
	environment(async (site) => {
		const { state, page, scrolled } = site;
		await openHelp(site, 'FAQ', 14);
		await openPage(site, 2, 2);
		const card = page.card('Entry 14');
		const lost = watch(() => !document.contains(card));
		for (const [press, next, noticeStatus] of [
			['Unpublish', 'Publish', 'HOLD'],
			['Publish', 'Unpublish', 'ACTIVE'],
		]) {
			state.offline = true;
			page.button(press, card).click();
			assert.ok(isBelow(await page.message(offlineText), page.button(press, card)));
			state.offline = false;
			state.answer = ({ input }) => {
				assert.deepEqual(input, { entryId: id('Entry 14'), noticeStatus });
				state.rows = [...state.rows.slice(0, 13), { ...state.rows[13], noticeStatus }];
			};
			const moves = scrolled.length;
			page.button(press, card).click();
			const message = await page.message('Saved');
			await page.settle();
			assert.ok(card.contains(message), 'on the entry');
			assert.ok(isBelow(message, page.button(next, card)), 'below the button');
			assert.equal(scrolled.length, moves + 1, 'the page moves no further than the message needs');
		}
		assert.ok(isPage(page, 2));
		assert.equal(lost(), false);
	}));
test('an entry that leaves the filtered Help Center list has the message above the list', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		await openHelp(site, 'FAQ', 2, { noticeStatus: 'HOLD' });
		await page.choose('Publication status', 'HOLD');
		await until(() => page.cards().length === 2, 'the filtered list');
		state.answer = () => {
			state.rows = [state.rows[0], { ...state.rows[1], noticeStatus: 'ACTIVE' }];
		};
		page.button('Publish', page.card('Entry 2')).click();
		const message = await page.message('Saved');
		await page.settle();
		assert.equal(page.cards().length, 1);
		assert.ok(isBelow(page.card('Entry 1'), message));
	}));
const remove = async (site, name) => {
	await openWindow(site, 'Delete permanently', site.page.card(name));
	site.page.button('Delete permanently', dialog()).click();
};
test('the window for deleting closes, and the reason is on the entry, or above the list when it is gone', () =>
	environment(async (site) => {
		const { state, page } = site;
		await openHelp(site, 'FAQ', 3);
		state.offline = true;
		await remove(site, 'Entry 2');
		const failure = await page.message(offlineText);
		assert.ok(!dialog(), 'closed without a connection');
		assert.ok(page.card('Entry 2').contains(failure));

		state.offline = false;
		state.answer = () => {
			state.rows = state.rows.filter((item) => item._id !== id('Entry 2'));
			return gone;
		};
		await remove(site, 'Entry 2');
		const refusal = await page.message(goneText);
		await page.settle();
		assert.ok(!dialog(), 'closed after a refusal');
		assert.equal(page.cards().length, 2);
		assert.ok(isBelow(page.card('Entry 1'), refusal));

		state.answer = () => {
			state.rows = [state.rows[0]];
		};
		await remove(site, 'Entry 3');
		const message = await page.message('Saved');
		await page.settle();
		assert.deepEqual(page.texts(), ['Saved']);
		assert.ok(isBelow(page.card('Entry 1'), message));
		assert.deepEqual(
			state.requests.map(({ variables }) => variables),
			[{ entryId: id('Entry 2') }, { entryId: id('Entry 3') }],
		);
	}));
test('deleting the last entry of a page goes back one page and keeps the message', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		await openHelp(site, 'FAQ', 13);
		await openPage(site, 2, 1);
		const empty = watch(() => page.texts().includes('No results'));
		state.answer = () => {
			state.rows = state.rows.slice(0, 12);
		};
		await remove(site, 'Entry 13');
		await until(() => page.cards().length === 12, 'the first page');
		await page.settle();
		assert.ok(isBelow(page.cards()[0], await page.message('Saved')));
		assert.equal(empty(), false, 'the list never looks empty');
	}));
for (const [component, press] of [
	['AdminMembers', 'Save member'],
	['HelpCenterManager', 'Unpublish'],
])
	test(`when only the reload fails, ${component} says "Saved" above that, and on the record after "Retry"`, () =>
		environment(async (site) => {
			const { state, page, until } = site;
			const create = component === 'AdminMembers' ? person : entry;
			state.rows = [create('First'), create('Second')];
			await page.show('ADMIN', component, { kind: 'FAQ' });
			if (component === 'AdminMembers') await page.choose('Status', 'BLOCK', await openEditor(site, 'First'));
			state.answer = () => {
				state.offline = true;
			};
			page.button(press).click();
			await until(() => page.texts().length === 2, 'both messages');
			assert.deepEqual(page.texts(), ['Saved', offlineText]);
			state.offline = false;
			page.button('Retry').click();
			await until(() => page.cards().length, 'the records');
			await page.settle();
			assert.deepEqual(page.texts(), ['Saved']);
			assert.ok(page.cards()[0].contains(page.messages()[0]));
		}));

const filter = (label, value) => (page) => page.choose(label, value);
const otherPage = (page) => page.button('Page 2').click();
const press = (text) => (page) => page.button(text).click();
// Each list, an action with a message, and everything that shows other records or opens a form. Filters are used on the
// first page, because they also go back to it.
for (const [component, props, type, rows, action, changes] of [
	['Follows', { memberId: id('Owner') }, 'USER', many(13, follow, 'Person'), 'Follow', [otherPage]],
	['AgentDirectory', {}, 'USER', many(13, person, 'Person'), 'Follow', [filter('Search agents', 'P'), otherPage]],
	[
		'AdminMembers',
		{},
		'ADMIN',
		many(25, person, 'Person'),
		'Copy ID',
		[
			filter('Search members', 'P'),
			filter('Role', 'AGENT'),
			filter('Status', 'ACTIVE'),
			filter('Rows per page', '24'),
			otherPage,
			press('Edit member'),
		],
	],
	[
		'HelpCenterManager',
		{ kind: 'FAQ' },
		'ADMIN',
		many(13, entry, 'Entry'),
		'Unpublish',
		[
			filter('Search Help Center', 'E'),
			filter('Publication status', 'ACTIVE'),
			filter('FAQ topic', 'OTHER'),
			otherPage,
			press('Delete permanently'),
			press('Create FAQ'),
		],
	],
])
	test(`the message in ${component} goes away with other records`, () =>
		environment(async ({ state, page, until }) => {
			state.rows = rows;
			await page.show(type, component, props);
			for (const [index, change] of changes.entries()) {
				await until(() => page.button(action)?.disabled === false, action);
				state.offline = true;
				page.button(action).click();
				await until(() => page.texts().length, 'the message');
				state.offline = false;
				await change(page);
				await page.settle();
				assert.ok(page.button(action));
				assert.deepEqual(page.texts(), [], `change ${index + 1}`);
			}
		}));
