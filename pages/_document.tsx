import { Html, Head, Main, NextScript, DocumentProps } from 'next/document';

// Emailed links carry a one-time token in the fragment. Next.js restores the address it saw at startup,
// so the token must leave the address before Next.js loads. AccountRecovery reads and deletes it.
const takeRecoveryToken = `(function (l) {
	if (/\\/account\\/recovery\\/?$/.test(l.pathname) && /^#(reset|verify)=/.test(l.hash)) {
		window.__recoveryLink = l.hash.slice(1);
		history.replaceState(history.state, '', l.pathname + l.search);
	}
})(location)`;

export default function Document({ __NEXT_DATA__ }: DocumentProps) {
	return (
		<Html lang={__NEXT_DATA__.locale === 'kr' ? 'ko' : __NEXT_DATA__.locale || 'en'}>
			<Head>
				<link rel="icon" type="image/svg+xml" href="/img/logo/favicon.svg" />
				<script dangerouslySetInnerHTML={{ __html: takeRecoveryToken }} />
			</Head>
			<body>
				<Main />
				<NextScript />
			</body>
		</Html>
	);
}
