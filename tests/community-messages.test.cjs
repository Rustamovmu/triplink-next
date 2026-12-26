const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { messagePage, isBelow, offlineText } = require('./helpers/message-page.cjs');

const gone = { message: 'No data is found!', extensions: { code: 'NOT_FOUND' } };
const goneText = 'This record is unavailable.';
// Only admins see deleted articles and comments. A removed review stays in the list of its writer.
const lists = {
	MY_REVIEWS: (row) => Boolean(row.reviewStatus),
	ADMIN_REVIEWS: (row) => Boolean(row.reviewStatus),
	ARTICLES: (row, search) =>
		row.articleStatus === 'ACTIVE' && (!search.articleCategory || search.articleCategory === row.articleCategory),
	ADMIN_ARTICLES: (row, search) => row.articleStatus === search.articleStatus,
	COMMENTS: (row) => row.commentStatus === 'ACTIVE',
	ADMIN_COMMENTS: (row) => Boolean(row.commentStatus),
};
const environment = messagePage({
	files: ['Reviews', 'Community'],
	queries: [...Object.keys(lists), 'ARTICLE'],
	mutations: [
		'UPDATE_REVIEW',
		'REMOVE_REVIEW',
		'ADMIN_REVIEW_UPDATE',
		'ARTICLE_LIKE',
		'CREATE_ARTICLE',
		'UPDATE_ARTICLE',
		'ADMIN_ARTICLE_UPDATE',
		'ADMIN_ARTICLE_REMOVE',
		'CREATE_COMMENT',
		'UPDATE_COMMENT',
		'ADMIN_COMMENT_UPDATE',
		'ADMIN_COMMENT_REMOVE',
	],
	find: (name, { articleId, input }, { rows }) =>
		name === 'ARTICLE'
			? rows.find((row) => row._id === articleId)
			: rows.filter((row) => lists[name](row, input.search)),
});
const id = (name) => Buffer.from(name.padEnd(12)).toString('hex');
const second = id('Second');
const review = (name, values) => ({
	_id: id(name),
	reviewComment: 'A good trip',
	reviewRating: 5,
	reviewStatus: 'ACTIVE',
	tourData: { tourTitle: name },
	...values,
});
const article = (name, values) => ({
	_id: id(name),
	memberId: 'member',
	articleTitle: name,
	articleContent: 'A long journey',
	articleCategory: 'FREE',
	articleStatus: 'ACTIVE',
	articleLikes: 0,
	articleComments: 0,
	articleViews: 0,
	createdAt: '2026-10-10T12:00:00Z',
	...values,
});
const comment = (name, values) => ({
	_id: id(name),
	memberId: 'member',
	memberData: { memberNick: name },
	commentContent: 'A kind word',
	commentStatus: 'ACTIVE',
	...values,
});
const comments = { articleId: id('Article') };
const commentField = 'Comment (1–100 characters)';

// Every button that changes a record. "after" is the changed record; without it, the record leaves the list.
const actions = [
	{
		...{ who: 'USER', list: 'ReviewsPanel', row: review, press: 'Save review' },
		sent: ['UPDATE_REVIEW', { input: { reviewId: second, reviewRating: 5, reviewComment: 'A good trip' } }],
		after: {},
	},
	{
		...{ who: 'USER', list: 'ReviewsPanel', row: review, press: 'Remove review' },
		question: 'Remove this review?',
		sent: ['REMOVE_REVIEW', { reviewId: second }],
		after: { reviewStatus: 'DELETE' },
	},
	{
		...{ who: 'ADMIN', list: 'ReviewsPanel', props: { admin: true }, row: review, press: 'HIDDEN' },
		fill: ['Moderation reason', 'Not polite'],
		sent: [
			'ADMIN_REVIEW_UPDATE',
			{ input: { reviewId: second, reviewStatus: 'HIDDEN', moderationReason: 'Not polite' } },
		],
		after: { reviewStatus: 'HIDDEN' },
	},
	{
		...{ who: 'AGENT', list: 'ArticlesList', props: { mine: true }, row: article, press: 'Delete' },
		question: 'Delete this article?',
		sent: ['UPDATE_ARTICLE', { input: { _id: second, articleStatus: 'DELETE' } }],
	},
	{
		...{ who: 'ADMIN', list: 'ArticlesList', props: { admin: true }, row: article, press: 'Delete' },
		question: 'Delete this article?',
		sent: ['ADMIN_ARTICLE_UPDATE', { input: { _id: second, articleStatus: 'DELETE' } }],
	},
	{
		...{ who: 'ADMIN', list: 'ArticlesList', props: { admin: true }, row: article, press: 'Permanently remove' },
		before: { articleStatus: 'DELETE' },
		question: 'Permanently remove this deleted article and its relationships?',
		sent: ['ADMIN_ARTICLE_REMOVE', { articleId: second }],
	},
	{
		...{ who: 'USER', list: 'ArticleComments', props: comments, row: comment, press: 'Save' },
		sent: ['UPDATE_COMMENT', { input: { _id: second, commentContent: 'A kind word' } }],
		after: {},
	},
	{
		...{ who: 'USER', list: 'ArticleComments', props: comments, row: comment, press: 'Delete' },
		sent: ['UPDATE_COMMENT', { input: { _id: second, commentStatus: 'DELETE' } }],
	},
	{
		...{ who: 'ADMIN', list: 'ArticleComments', props: { ...comments, admin: true }, row: comment, press: 'Delete' },
		sent: ['ADMIN_COMMENT_UPDATE', { input: { _id: second, commentStatus: 'DELETE' } }],
		after: { commentStatus: 'DELETE' },
	},
	{
		...{ who: 'ADMIN', list: 'ArticleComments', props: { ...comments, admin: true }, row: comment },
		press: 'Permanently remove',
		before: { commentStatus: 'DELETE' },
		question: 'Permanently remove this comment?',
		sent: ['ADMIN_COMMENT_REMOVE', { commentId: second }],
	},
];
// The second record is used, so that a message above the list is not on its card by accident.
const open = async ({ state, page, until }, { who, list, props, row, press, before, fill }) => {
	state.rows = [row('First', before), row('Second', before)];
	await page.show(who, list, props);
	if (before?.articleStatus) await page.choose('Status', before.articleStatus);
	await until(() => page.cards().length === 2 && !document.querySelector('progress'), 'two records');
	const card = page.card('Second');
	if (press === 'Save') page.button('Edit', card).click();
	if (fill) await page.choose(...fill, card);
	await until(() => page.button(press, card), press);
	return card;
};
for (const action of actions) {
	const { who, list, press, question, sent, after } = action;
	test(`${who} "${press}" in ${list} explains a failure on the card and shows "Saved" ${
		after ? 'there' : 'above the list'
	}`, () =>
		environment(async (site) => {
			const { state, page } = site;
			window.confirm = () => true;
			const card = await open(site, action);
			state.offline = true;
			page.button(press, card).click();
			const failure = await page.message(offlineText);
			assert.ok(card.contains(failure), 'on the card that was used');
			assert.ok(isBelow(failure, page.button(press, card)), 'below the button');
			await page.settle();
			assert.equal(page.cards().length, 2, 'an unreachable server does not replace the list');

			state.offline = false;
			state.answer = () => {
				state.rows = [state.rows[0], ...(after ? [{ ...state.rows[1], ...after }] : [])];
			};
			const loads = state.loaded.length;
			await page.doubleClick(page.button(press, card)); // Sends one request, see below.
			const message = await page.message('Saved');
			await page.settle();
			assert.deepEqual(page.texts(), ['Saved']);
			assert.deepEqual(state.requests, [{ operationName: sent[0], variables: sent[1] }]);
			assert.equal(state.loaded.length, loads + 1, 'the list is loaded again');
			if (after) {
				assert.ok(card.contains(message), 'on the card, which stays during the reload');
				assert.ok(card.textContent.endsWith('Saved'), 'below everything else');
			} else {
				assert.equal(page.cards().length, 1);
				assert.ok(isBelow(page.card('First'), message), 'above the list');
			}
		}));
	if (question)
		test(`"Cancel" after "${question}" for ${who} sends nothing and shows no message`, () =>
			environment(async (site) => {
				const { state, page } = site;
				const questions = [];
				let answer = false;
				window.confirm = (text) => {
					questions.push(text);
					return answer;
				};
				const card = await open(site, action);
				page.button(press, card).click();
				await page.settle();
				assert.deepEqual(page.texts(), []);

				// An older message goes away, because it would look like the answer.
				answer = true;
				state.offline = true;
				page.button(press, card).click();
				await page.message(offlineText);
				answer = false;
				state.offline = false;
				page.button(press, card).click();
				await page.settle();
				assert.deepEqual(page.texts(), []);
				assert.deepEqual(questions, [question, question, question]);
				assert.equal(state.requests.length, 0);
			}));
}
for (const action of [actions[0], actions[3], actions[7]])
	test(`${action.list} is loaded again when the record is gone, and the reason stays above it`, () =>
		environment(async (site) => {
			const { state, page } = site;
			window.confirm = () => true;
			const card = await open(site, action);
			state.answer = () => {
				state.rows = [state.rows[0]];
				return gone;
			};
			const loads = state.loaded.length;
			page.button(action.press, card).click();
			const message = await page.message(goneText);
			await page.settle();
			assert.equal(state.loaded.length, loads + 1);
			assert.equal(page.cards().length, 1);
			assert.ok(isBelow(page.card('First'), message), 'above the list');
			assert.deepEqual(page.texts(), [goneText]);
		}));
test('a review that was hidden while the page was open shows its new status next to the reason', () =>
	environment(async (site) => {
		const { state, page } = site;
		const card = await open(site, actions[0]);
		state.answer = () => {
			state.rows = [state.rows[0], review('Second', { reviewStatus: 'HIDDEN' })];
			return gone;
		};
		page.button('Save review', card).click();
		assert.ok(card.contains(await page.message(goneText)));
		await page.settle();
		assert.match(card.textContent, /HIDDEN/);
		assert.ok(!page.button('Save review', card), 'a hidden review cannot be edited');
		assert.deepEqual(page.texts(), [goneText]);
	}));

// Each list, and everything that shows other records.
for (const [action, changes] of [
	[actions[0], [(page) => page.button('Page 2').click()]],
	[
		actions[3],
		[
			(page) => page.choose('Category', 'FREE'),
			(page) => page.button('Page 2').click(),
			async (page) => {
				page.button('Edit').click();
				await page.settle();
				page.button('Back to articles').click();
			},
		],
	],
	[actions[4], [(page) => page.choose('Status', 'DELETE')]],
	[actions[7], [(page) => page.button('Page 2').click()]],
])
	test(`the message in ${action.list} for ${action.who} goes away with other records`, () =>
		environment(async (site) => {
			const { state, page } = site;
			window.confirm = () => true;
			await open(site, action);
			state.rows.push(article('Third', { articleStatus: 'DELETE' }));
			for (const change of changes) {
				state.offline = true;
				page.button(action.press, page.card('Second')).click();
				await page.message(offlineText);
				state.offline = false;
				await change(page);
				await page.settle();
				assert.ok(page.cards().length);
				assert.deepEqual(page.texts(), []);
			}
		}));

test('a posted comment shows its message right below the button, also from another page', () =>
	environment(async ({ state, page, until }) => {
		let articleLoads = 0;
		state.rows = [comment('First')];
		await page.show('USER', 'ArticleComments', { ...comments, onChanged: async () => articleLoads++ });
		page.button('Page 2').click();
		await until(() => state.loaded.length === 2 && !document.querySelector('progress'), 'page 2');
		await page.choose(commentField, ' New words ');
		state.offline = true;
		page.send();
		assert.ok(isBelow(await page.message(offlineText), page.button('Post comment')));
		assert.equal(page.field(commentField).value, ' New words ', 'the text stays after a failure');

		state.offline = false;
		state.answer = ({ input }) => {
			state.rows = [comment('Second', { commentContent: input.commentContent }), ...state.rows];
		};
		page.send();
		const message = await page.message('Saved');
		await page.settle();
		assert.deepEqual(page.texts(), ['Saved'], 'the message stays when the first page is shown');
		assert.ok(isBelow(message, page.button('Post comment')), 'below the button');
		assert.ok(isBelow(page.card('New words'), message), 'above the comments');
		assert.equal(page.cards().length, 2);
		assert.equal(page.field(commentField).value, '');
		assert.equal(articleLoads, 1, 'the article shows the new number of comments');
		assert.deepEqual(state.requests, [
			{
				operationName: 'CREATE_COMMENT',
				variables: { input: { commentRefId: comments.articleId, commentContent: 'New words' } },
			},
		]);
	}));
test('the comment form and the comments show one message at a time', () =>
	environment(async (site) => {
		const { state, page } = site;
		const card = await open(site, actions[6]);
		await page.choose(commentField, 'New words');
		page.send();
		await page.message('Saved');
		page.button('Save', card).click();
		await page.settle();
		assert.ok(card.contains(await page.message('Saved')), 'only on the comment');
		await page.choose(commentField, 'More words');
		state.offline = true;
		page.send();
		assert.ok(!card.contains(await page.message(offlineText)), 'only at the form');
	}));
test('a saved article shows its message on its card, or above the list when it left the category', () =>
	environment(async (site) => {
		const { state, page, until, scrolled } = site;
		await open(site, actions[3]);
		state.answer = ({ input }) => {
			state.rows = [state.rows[0], { ...state.rows[1], ...input }];
		};
		const save = async (field, value) => {
			page.button('Edit', page.card('Second')).click();
			await until(() => page.button('Save article')?.disabled === false, 'the form');
			document.querySelector(`[name="${field}"]`).value = value;
			page.send();
			const message = await page.message('Saved');
			await page.settle();
			assert.deepEqual(page.texts(), ['Saved']);
			assert.ok(!page.button('Save article'), 'the form is closed');
			return message;
		};
		const message = await save('title', 'Second, with a new title');
		assert.ok(page.card('Second, with a new title').contains(message));
		assert.ok(scrolled.at(-2)?.element === page.card('Second, with a new title'), 'the title is visible as well');

		await page.choose('Category', 'FREE');
		await page.settle();
		const above = await save('category', 'NEWS');
		assert.equal(page.cards().length, 1);
		assert.ok(isBelow(page.card('First'), above));
	}));
test('the comments of an article open inside it, and the same button closes them', () =>
	environment(async ({ state, page, until }) => {
		state.rows = [article('First', { articleComments: 1 }), article('Second'), comment('Reader')];
		await page.show('ADMIN', 'ArticlesList', { admin: true });
		const shown = (card) => card.textContent.includes('Reader');
		const [first, card] = [page.card('First'), page.card('Second')];
		const button = page.button('Moderate comments', card);
		assert.equal(button.getAttribute('aria-expanded'), 'false');
		button.click();
		await until(() => shown(card), 'the comments in the second article');
		assert.equal(button.textContent, 'Close comments');
		assert.equal(button.getAttribute('aria-expanded'), 'true');

		page.button('Moderate comments', first).click();
		await until(() => shown(first), 'the comments in the first article');
		assert.ok(!shown(card), 'one article at a time');

		// The number on the article changes with its comments.
		state.answer = () => {
			state.rows = [article('First'), state.rows[1]];
		};
		assert.match(first.textContent, /1 comments/);
		const [, reader] = page.cards();
		page.button('Delete', reader).click();
		assert.ok(isBelow(await page.message('Saved'), page.button('Close comments', first)));
		await until(() => /0 comments/.test(first.textContent), 'the new number');
		page.button('Close comments', first).click();
		await until(() => page.button('Moderate comments', first), 'the closed comments');
		assert.deepEqual(page.texts(), []);
	}));
test('removing an article for good also closes its comments', () =>
	environment(async (site) => {
		const { state, page, until } = site;
		window.confirm = () => true;
		const card = await open(site, actions[5]);
		state.rows.push(comment('Reader'));
		page.button('Moderate comments', card).click();
		await until(() => page.card('Reader'), 'the comments');
		state.answer = () => {
			state.rows = state.rows.filter((row) => row._id !== second);
		};
		page.button('Permanently remove', card).click();
		await page.message('Saved');
		assert.ok(!page.card('Reader'));
	}));
test('a failed like is explained below its button, in the list and on the article page', () =>
	environment(async ({ state, page }) => {
		state.rows = [article('First'), article('Second')];
		const like = async (button) => {
			state.offline = true;
			button.click();
			assert.ok(isBelow(await page.message(offlineText), button));
			state.offline = false;
		};
		await page.show('USER', 'ArticlesList', { community: true });
		await like(page.card('Second').querySelector('button'));
		state.address = { id: second };
		await page.show('USER', 'CommunityDetail');
		await page.settle();
		await like(page.button('♡ Like'));
	}));
test('the English status of a removed review or comment is not a command', () => {
	assert.equal(JSON.parse(fs.readFileSync('public/locales/en/common.json', 'utf8')).DELETE, 'Deleted');
});
