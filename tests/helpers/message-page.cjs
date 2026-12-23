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
	compiled[file]((name) => (name in mocks ? mocks[name] : require(name)), exported);
	return exported;
};
const operations = (kind, names) =>
	Object.fromEntries(
		names.map((name) => [name, apollo.gql(`${kind} ${name}($input: Input) { result: ${name}(input: $input) }`)]),
	);

// A page with the lists and forms from the given files. Components, error texts and Apollo Client are real and have
// normal timing, because a reload can remove a card and its message. Only the API and the MUI components are replaced.
// find: what a query returns, an array for a list. saved: what a successful mutation returns.
const messagePage =
	({ files, queries, mutations, find, saved = { _id: 'new' } }) =>
	async (work) => {
		const keys = ['window', 'document', 'HTMLElement', 'FormData', 'IS_REACT_ACT_ENVIRONMENT'];
		const before = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(global, key)]));
		const warn = console.warn;
		console.warn = () => {}; // Queries named in refetchQueries are not on these small test pages.
		const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
		for (const key of ['document', 'HTMLElement', 'FormData']) global[key] = dom.window[key];
		global.window = dom.window;
		global.IS_REACT_ACT_ENVIRONMENT = false;
		// jsdom has no layout, so this only records what would be scrolled into view.
		const scrolled = [];
		dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
			scrolled.push({ element: this, ...options });
		};
		// The API: queries read state.rows, mutations run state.answer, which can return an error.
		const state = { rows: [], requests: [], loaded: [], answer: () => {} };
		const link = new apollo.ApolloLink(
			({ operationName, variables }) =>
				new apollo.Observable((observer) => {
					setTimeout(() => {
						if (state.offline) return observer.error(new TypeError('Failed to fetch'));
						let result = saved;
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
							const error = state.answer(variables);
							if (error) {
								observer.next({ data: null, errors: [error] });
								return observer.complete();
							}
						}
						observer.next({ data: { result } });
						observer.complete();
					}, 10);
				}),
		);
		const h = React.createElement;
		const box = ({ children, component = 'div', className, onSubmit }) =>
			h(component, { className, onSubmit }, children);
		const memberVar = apollo.makeVar(null);
		const documents = { ...operations('query', queries), ...operations('mutation', mutations) };
		// The real editor needs a browser with a layout.
		const Editor = ({ onReady }) => {
			React.useEffect(() => onReady(true), []);
			return null;
		};
		const shared = {
			'next-i18next': {
				useTranslation: () => ({
					t: (key, values = {}) => key.replace(/{{(\w+)}}/g, (_, name) => values[name] ?? ''),
					i18n: { language: 'en' },
				}),
			},
			'next/dynamic': { __esModule: true, default: () => Editor },
			'next/image': { __esModule: true, default: () => null },
			'next/link': { __esModule: true, default: ({ children }) => h('a', null, children) },
			'next/router': { useRouter: () => ({ locale: 'en', isReady: true, query: state.address ?? {} }) },
			'@mui/material': {
				...Object.fromEntries(
					['Avatar', 'Box', 'Stack', 'Typography', 'CardContent', 'Container'].map((name) => [name, box]),
				),
				Card: ({ children }) => h('article', null, children),
				Alert: React.forwardRef(function Alert({ children, severity }, ref) {
					return h('div', { ref, role: 'alert', 'data-severity': severity }, children);
				}),
				Button: ({ children, onClick, disabled, type = 'button', component = 'button' }) =>
					h(component, { onClick, disabled, type }, children),
				CircularProgress: () => h('progress'),
				MenuItem: ({ value, children }) => h('option', { value }, children),
				Pagination: ({ onChange }) => h('button', { onClick: () => onChange(null, 2) }, 'Page 2'),
				TextField: ({ select, label, name, defaultValue, value, onChange, children }) =>
					h(
						select ? 'select' : 'input',
						{ 'aria-label': label, 'data-value': value, name, defaultValue, value, onChange },
						children,
					),
			},
			'../../../apollo/store': { memberVar, sessionVar: apollo.makeVar('authenticated') },
			'../../../apollo/user/triplink': documents,
			'../../../apollo/admin/triplink': documents,
			'../../types/triplink': load('libs/types/triplink/index.ts'),
			'../../triplink/rules': load('libs/triplink/rules.ts'),
			'../../triplink/locale': { formatCurrency: String },
			'../../triplink/errors': load('libs/triplink/errors.ts'),
			'../../uploads': {},
			'./articleFormat': load('libs/components/triplink/articleFormat.ts'),
		};
		shared['../../triplink/BrowsingMemoryProvider'] = require('./browsing-memory.cjs')(shared);
		shared['./ArticleContent'] = load('libs/components/triplink/ArticleContent.tsx', shared);
		shared['./Common'] = load('libs/components/triplink/Common.tsx', shared);
		const components = Object.assign({}, ...files.map((file) => load(`libs/components/triplink/${file}.tsx`, shared)));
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
					() => document.querySelector('article, form, [role="alert"]') && !document.querySelector('progress'),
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
			texts: () => page.messages().map((message) => message.textContent),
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
				await new Promise((resolve) => setTimeout(resolve, 20));
			},
			send: () =>
				document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })),
			settle: () => new Promise((resolve) => setTimeout(resolve, 80)),
		};
		try {
			await work({ state, page, until });
		} finally {
			root.unmount();
			await new Promise((resolve) => setTimeout(resolve, 30));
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
