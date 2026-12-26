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

const english = JSON.parse(fs.readFileSync('public/locales/en/common.json', 'utf8'));
const nothing = () => null;
const compiled = {};
const load = (file, mocks = {}) => {
	compiled[file] ??= new Function(
		'require',
		'exports',
		ts.transpileModule(fs.readFileSync(file, 'utf8'), {
			compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
		}).outputText,
	);
	const exported = {};
	compiled[file]((name) => {
		if (name in mocks) return mocks[name];
		return name.startsWith('@mui/icons-material/') ? { __esModule: true, default: nothing } : require(name);
	}, exported);
	return exported;
};
// Waits in short rounds. A busy computer also delays the rounds, so the page always gets its turn.
const rounds = async (count) => {
	for (let round = 0; round < count; round++) await new Promise((resolve) => setTimeout(resolve, 5));
};
const operations = (kind, names) =>
	Object.fromEntries(
		names.map((name) => [name, apollo.gql(`${kind} ${name}($input: Input) { result: ${name}(input: $input) }`)]),
	);

// A page with the lists and forms from the given files. Components, error texts and Apollo Client are real and have
// normal timing, because a reload can remove a card and its message. Only the API and the MUI components are replaced.
// files: the last ones can use the earlier ones, such as the lists on a profile.
// find: what a query returns, an array for a list with 30 records. saved: what a successful mutation returns.
const messagePage =
	({ files, queries, mutations, find, saved = { _id: 'new' } }) =>
	async (work) => {
		const keys = ['window', 'document', 'navigator', 'HTMLElement', 'FormData', 'IS_REACT_ACT_ENVIRONMENT'];
		const before = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
		const warn = console.warn;
		console.warn = () => {}; // Queries named in refetchQueries are not on these small test pages.
		const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
		for (const key of ['document', 'HTMLElement', 'FormData']) global[key] = dom.window[key];
		Object.defineProperty(global, 'navigator', { configurable: true, value: dom.window.navigator });
		global.window = dom.window;
		global.IS_REACT_ACT_ENVIRONMENT = false;
		// jsdom has no layout, so this only records what would be scrolled into view.
		const scrolled = [];
		dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
			scrolled.push({ element: this, ...options });
		};
		// The API: queries read state.rows, mutations run state.answer. Both can return an error, which has a message.
		const state = { rows: [], requests: [], loaded: [], answer: () => {} };
		const link = new apollo.ApolloLink(
			({ operationName, variables }) =>
				new apollo.Observable((observer) => {
					setTimeout(() => {
						if (state.offline) return observer.error(new TypeError('Failed to fetch'));
						let result;
						if (queries.includes(operationName)) {
							state.loaded.push(operationName);
							result = find(operationName, variables, state);
							if (Array.isArray(result))
								result = {
									list: result.map((row) => ({ ...row, page: variables.input.page })),
									metaCounter: [{ total: 30 }],
								};
						} else {
							state.requests.push({ operationName, variables });
							result = state.answer(variables) ?? saved;
						}
						observer.next(result?.message ? { data: null, errors: [result] } : { data: { result } });
						observer.complete();
					}, 10);
				}),
		);
		const h = React.createElement;
		const box = ({ children, component = 'div', className, onSubmit, 'aria-hidden': hidden }) =>
			h(component, { className, onSubmit, 'aria-hidden': hidden }, children);
		const memberVar = apollo.makeVar(null);
		const documents = { ...operations('query', queries), ...operations('mutation', mutations) };
		documents.openDecisions = load('apollo/admin/triplink.ts').openDecisions;
		// The real editor needs a browser with a layout.
		const Editor = ({ onReady }) => {
			React.useEffect(() => onReady(true), []);
			return null;
		};
		const shared = {
			'next-i18next': {
				useTranslation: () => ({
					// English keys are their own text. A text without a translation is replaced, as on the real page.
					t: (key, values = {}) =>
						(state.translate ?? ((text) => text))(key in english ? key : values.defaultValue ?? key).replace(
							/{{(\w+)}}/g,
							(_, name) => values[name] ?? '',
						),
					i18n: { language: 'en' },
				}),
			},
			'next/dynamic': { __esModule: true, default: () => Editor },
			'next/image': { __esModule: true, default: () => null },
			'next/link': {
				__esModule: true,
				default: ({ children, href, className }) =>
					h('a', { className, href: typeof href === 'string' ? href : undefined }, children),
			},
			'next/router': {
				useRouter: () => ({
					locale: 'en',
					isReady: !state.starting,
					query: state.address ?? {},
					pathname: state.pathname,
				}),
			},
			'@mui/material': {
				...Object.fromEntries(
					['Avatar', 'Box', 'Stack', 'Typography', 'CardContent', 'Container', 'DialogTitle', 'DialogContent']
						.concat('DialogActions')
						.map((name) => [name, box]),
				),
				Card: ({ children, className }) => h('article', { className }, children),
				Paper: ({ children, className }) => h('article', { className }, children),
				Chip: ({ label }) => h('span', null, label),
				Dialog: ({ children, open }) => open && h('div', { role: 'dialog' }, children),
				Alert: React.forwardRef(function Alert({ children, severity, action }, ref) {
					return h('div', { ref, role: 'alert', 'data-severity': severity }, h('span', null, children), action);
				}),
				Button: ({ children, onClick, disabled, type = 'button', component = 'button', ...props }) =>
					h(component, { onClick, disabled, type, 'aria-expanded': props['aria-expanded'] }, children),
				CircularProgress: () => h('progress'),
				List: box,
				ListItemButton: ({ children }) => h('span', { className: 'menu-item' }, children),
				ListItemIcon: box,
				ListItemText: ({ primary }) => h('span', null, primary),
				MenuItem: ({ value, children }) => h('option', { value }, children),
				Pagination: ({ count, page, onChange }) =>
					[...Array(count).keys()].map((index) =>
						h(
							'button',
							{ key: index, 'aria-current': page === index + 1, onClick: () => onChange(null, index + 1) },
							`Page ${index + 1}`,
						),
					),
				TextField: ({ select, label, name, defaultValue, value, onChange, disabled, inputProps, children }) =>
					h(
						select ? 'select' : 'input',
						{ ...inputProps, 'aria-label': label, 'data-value': value, name, defaultValue, value, onChange, disabled },
						children,
					),
			},
			'../../../apollo/store': { memberVar, sessionVar: apollo.makeVar('authenticated') },
			'../../../apollo/user/triplink': documents,
			'../../../apollo/admin/triplink': documents,
			'../../types/triplink': load('libs/types/triplink/index.ts'),
			'../../triplink/rules': load('libs/triplink/rules.ts'),
			'../../triplink/locale': load('libs/triplink/locale.ts'),
			'../../triplink/errors': load('libs/triplink/errors.ts'),
			'../../uploads': {},
			// The real function loads the member again, so the page gets a new object.
			'../../auth': {
				refreshCurrentMember: async () => {
					if (state.offline) throw new apollo.ApolloError({ networkError: new TypeError('Failed to fetch') });
					memberVar({ ...memberVar() });
				},
			},
			'../../auth/security': {},
			'./articleFormat': load('libs/components/triplink/articleFormat.ts'),
			'./Tours': { TourGrid: nothing, TourList: nothing, PublicReviews: nothing },
			'./Community': { ArticlesList: nothing },
		};
		shared['../../triplink/BrowsingMemoryProvider'] = require('./browsing-memory.cjs')(shared);
		shared['./ArticleContent'] = load('libs/components/triplink/ArticleContent.tsx', shared);
		shared['./Common'] = load('libs/components/triplink/Common.tsx', shared);
		// The names that components in other folders use for the same files.
		shared['../../../../apollo/admin/triplink'] = documents;
		shared['../../../types/triplink'] = shared['../../types/triplink'];
		shared['../../triplink/Common'] = shared['../triplink/Common'] = shared['./Common'];
		shared['../../cs/Faq'] = load('libs/components/cs/Faq.tsx', shared);
		// The admin pages. Their layout only adds the menu and the check of the role.
		shared['../../../libs/triplink/serverSideTranslations'] = {};
		shared['../../../libs/components/layout/LayoutAdmin'] = { __esModule: true, default: (Component) => Component };
		shared['../../../libs/components/triplink/Session'] = { Access: ({ children }) => children };
		shared['../../../libs/components/triplink/Common'] = shared['./Common'];
		const components = {};
		for (const file of files) {
			const { default: main, ...named } = load(`libs/components/triplink/${file}.tsx`, shared);
			shared[`./${file}`] = shared[`../../../libs/components/triplink/${file}`] = named;
			Object.assign(components, named, main && { [main.name]: main });
		}
		const root = createRoot(document.getElementById('root'));
		// Without this, Apollo Client keeps the process open for ten seconds to suggest its browser extension.
		const client = new apollo.ApolloClient({ link, cache: new apollo.InMemoryCache(), connectToDevTools: false });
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
					() =>
						document.querySelector('article, form, table, button, nav, [role="alert"]') &&
						!document.querySelector('progress'),
					name,
				);
			},
			cards: () => [...document.querySelectorAll('article')],
			card: (text) => page.cards().find((card) => card.textContent.includes(text)),
			button: (text, within = document) =>
				[...within.querySelectorAll('button')].find((button) => button.textContent === text),
			field: (label, within = document) => within.querySelector(`[aria-label="${label}"]`),
			// The notice about simulated payments is always there.
			messages: () =>
				[...document.querySelectorAll('[role="alert"]')].filter((item) => !item.textContent.startsWith('Payments and')),
			// Without the button "Retry".
			texts: () => page.messages().map((message) => message.firstChild.textContent),
			message: async (text) => {
				await until(() => page.texts().includes(text), `message "${text}" in ${JSON.stringify(page.texts())}`);
				assert.deepEqual(page.texts(), [text]);
				await until(() => scrolled.at(-1)?.element === page.messages()[0], `scroll to "${text}"`);
				assert.equal(scrolled.at(-1).block, 'nearest');
				return page.messages()[0];
			},
			choose: async (label, value, within) => {
				const field = page.field(label, within);
				Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
				field.dispatchEvent(new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
				await rounds(4);
			},
			// The second click comes before the page can react. After that, the button is disabled until there is an answer.
			doubleClick: async (button) => {
				button.click();
				button.click();
				await null;
				assert.equal(button.disabled, true, 'the button is disabled while sending');
			},
			send: () =>
				document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })),
			settle: () => rounds(16),
		};
		try {
			await work({ state, page, until, scrolled });
		} finally {
			root.unmount();
			await rounds(6);
			client.stop();
			dom.window.close();
			console.warn = warn;
			for (const [key, descriptor] of Object.entries(before)) {
				if (descriptor) Object.defineProperty(global, key, descriptor);
				else delete global[key];
			}
		}
	};
const isBelow = (message, element) =>
	Boolean(element.compareDocumentPosition(message) & window.Node.DOCUMENT_POSITION_FOLLOWING);
const offlineText = 'Unable to reach the server. Please retry.';

module.exports = { messagePage, isBelow, offlineText };
