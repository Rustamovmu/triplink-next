const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ts = require('typescript');

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
for (const [name, value] of Object.entries({
	window: dom.window,
	document: dom.window.document,
	navigator: dom.window.navigator,
	HTMLElement: dom.window.HTMLElement,
	DocumentFragment: dom.window.DocumentFragment,
}))
	Object.defineProperty(global, name, { configurable: true, value });
// jsdom has no layout. In this one, each line of text in a field is 20 pixels high.
Object.defineProperty(dom.window.HTMLTextAreaElement.prototype, 'scrollHeight', {
	get() {
		return this.value.split('\n').length * 20;
	},
});

const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = require('react-dom/test-utils');
const { TextField } = require('@mui/material');
const { ThemeProvider, createTheme } = require('@mui/material/styles');
global.IS_REACT_ACT_ENVIRONMENT = true;
const h = React.createElement;

// Loads the real files. Only the packages in mocks are replaced.
const loaded = {};
const load = (file, mocks = {}) => {
	if (loaded[file]) return loaded[file];
	const exported = (loaded[file] = {});
	const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
		compilerOptions: { module: 1, target: 99, jsx: 2, esModuleInterop: true },
	}).outputText;
	new Function('require', 'exports', code)((name) => {
		if (name in mocks) return mocks[name];
		if (!name.startsWith('.')) return require(name);
		const base = path.join(path.dirname(file), name);
		return load(
			[`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((one) => fs.existsSync(one)),
			mocks,
		);
	}, exported);
	return exported;
};
const theme = createTheme(load('scss/MaterialTheme/index.ts').light);
const show = async (content, work) => {
	const root = createRoot(document.getElementById('root'));
	await act(async () => root.render(h(ThemeProvider, { theme }, content)));
	try {
		await work();
	} finally {
		await act(async () => root.unmount());
	}
};
const frame = (field) => window.getComputedStyle(field.closest('.MuiOutlinedInput-root'));

test('a field with several lines grows with its text, and a field with one line keeps its height', () =>
	show(
		h(
			React.Fragment,
			null,
			h(TextField, { id: 'one' }),
			h(TextField, { id: 'several', multiline: true }),
			h(TextField, { id: 'choice', select: true, SelectProps: { native: true } }, h('option', null, 'Other')),
		),
		() => {
			assert.equal(frame(document.getElementById('one')).height, '48px');
			assert.equal(frame(document.getElementById('choice')).height, '48px');
			const several = frame(document.getElementById('several'));
			assert.equal(several.height, 'auto');
			assert.equal(several.minHeight, '48px');
			// One line of 23px and this space are 48px, as high as the other fields.
			assert.equal(several.paddingTop, '12.5px');
			assert.equal(several.paddingBottom, '12.5px');
		},
	));
test('the content of a Help Center entry shows 6 to 12 lines, so that "Save" stays near', async () => {
	const lines = (count) => Array(count).fill('Line').join('\n');
	const entry = (_id, count) => ({
		_id,
		noticeCategory: 'FAQ',
		noticeStatus: 'ACTIVE',
		faqTopic: 'OTHER',
		noticeTitle: `Entry with ${count}`,
		noticeContent: lines(count),
		createdAt: '2026-12-01T00:00:00Z',
		updatedAt: '2026-12-01T00:00:00Z',
	});
	const list = [entry('a', 1), entry('b', 9), entry('c', 200)];
	const { default: HelpCenterManager } = load('libs/components/admin/cs/HelpCenterManager.tsx', {
		'@apollo/client': {
			...require('@apollo/client'),
			useQuery: () => ({ loading: false, data: { result: { list, metaCounter: [{ total: list.length }] } } }),
			useMutation: () => [async () => ({})],
		},
		'next-i18next': { useTranslation: () => ({ t: (key) => key, i18n: { language: 'en' } }) },
		'next/router': { useRouter: () => ({ locale: 'en', isReady: true, query: {} }) },
	});
	await show(h(HelpCenterManager, { kind: 'FAQ' }), async () => {
		for (const [index, height] of [
			[0, 6 * 20],
			[1, 9 * 20],
			[2, 12 * 20],
		]) {
			const buttons = [...document.querySelectorAll('.triplink-help-center button')];
			await act(async () => buttons.filter((button) => button.textContent === 'Edit')[index].click());
			const field = document.querySelector('[role="dialog"] textarea:not([aria-hidden])');
			assert.equal(field.value, list[index].noticeContent);
			assert.equal(field.style.height, `${height}px`);
			const cancel = [...document.querySelectorAll('[role="dialog"] button')].find(
				(one) => one.textContent === 'Cancel',
			);
			await act(async () => cancel.click());
			await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
		}
	});
});
