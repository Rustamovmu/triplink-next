const production = process.env.NODE_ENV === 'production';
// Explicitly opt in only for a local browser preview, never for a public HTTP deployment.
const localPreview = process.env.TRIPLINK_LOCAL_PREVIEW === 'true';
const loopback = (hostname) =>
	hostname === 'localhost' || hostname.endsWith('.localhost') || /^127\./.test(hostname) || hostname === '[::1]';
function endpoint(name, value, protocols, pathname) {
	let url;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`${name} must be an absolute public endpoint URL`);
	}
	if (
		!protocols.includes(url.protocol) ||
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		url.pathname !== pathname
	)
		throw new Error(`${name} has an invalid protocol, credentials, query, fragment or path`);
	return url;
}
if (production && !process.env.REACT_APP_API_URL?.trim())
	throw new Error('REACT_APP_API_URL is required at build time in production; configure your public HTTPS API origin');
const tourImageOrigin = endpoint(
	'REACT_APP_API_URL',
	process.env.REACT_APP_API_URL?.trim() || 'http://localhost:3007',
	['http:', 'https:'],
	'/',
);
if (production) {
	const preview = localPreview && loopback(tourImageOrigin.hostname);
	if (localPreview && !preview) throw new Error('TRIPLINK_LOCAL_PREVIEW is restricted to loopback API URLs');
	if (
		!preview &&
		(tourImageOrigin.protocol !== 'https:' ||
			loopback(tourImageOrigin.hostname) ||
			!tourImageOrigin.hostname.includes('.') ||
			tourImageOrigin.hostname === '0.0.0.0')
	)
		throw new Error(
			'Production REACT_APP_API_URL must use a public HTTPS host; local previews require TRIPLINK_LOCAL_PREVIEW=true',
		);
}
const apiOrigin = tourImageOrigin.origin;
const graphql = endpoint(
	'REACT_APP_API_GRAPHQL_URL',
	process.env.REACT_APP_API_GRAPHQL_URL?.trim() || `${apiOrigin}/graphql`,
	['http:', 'https:'],
	'/graphql',
);
const websocketOrigin = apiOrigin.replace(/^http/, 'ws');
const websocket = endpoint(
	'REACT_APP_API_WS',
	process.env.REACT_APP_API_WS?.trim() || `${websocketOrigin}/chat`,
	['ws:', 'wss:'],
	'/chat',
);
if (graphql.origin !== apiOrigin || websocket.origin !== websocketOrigin)
	throw new Error(
		'REACT_APP_API_GRAPHQL_URL and REACT_APP_API_WS must match REACT_APP_API_URL (including port and TLS)',
	);

/** @type {import('next').NextConfig} */
const nextConfig = {
	reactStrictMode: true,
	images: {
		unoptimized:
			process.env.NODE_ENV === 'production' && ['localhost', '127.0.0.1', '[::1]'].includes(tourImageOrigin.hostname),
		remotePatterns: [
			{
				protocol: tourImageOrigin.protocol.replace(':', ''),
				hostname: tourImageOrigin.hostname,
				port: tourImageOrigin.port,
				pathname: '/uploads/tour/**',
			},
			{
				protocol: tourImageOrigin.protocol.replace(':', ''),
				hostname: tourImageOrigin.hostname,
				port: tourImageOrigin.port,
				pathname: '/uploads/article/**',
			},
		],
	},
	env: {
		REACT_APP_API_URL: apiOrigin,
		REACT_APP_API_GRAPHQL_URL: graphql.href,
		REACT_APP_API_WS: websocket.href,
	},
};

const { i18n } = require('./next-i18next.config');
nextConfig.i18n = i18n;

module.exports = nextConfig;
