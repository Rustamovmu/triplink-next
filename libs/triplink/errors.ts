type APIError = {
	graphQLErrors?: { message: string; extensions?: { code?: string } }[];
	networkError?: unknown;
	message?: string;
};
// API answers a member cannot act on, and the text shown instead. The first match is used.
// Field checks start with the lowercase field name; texts written by the forms start with a capital letter.
const clearTexts: [RegExp, string][] = [
	[
		/^Please provide jpg, jpeg or png images!$/,
		'A selected file is not a real JPEG or PNG image, or its name has the wrong ending. Choose another file.',
	],
	[/^Not Allowed Request!$/, 'This action is not available right now. Refresh the page and try again.'],
	[/^This account is not available!$/, 'This account is not available.'],
	[/^articleTitle must /, 'The title needs 3–50 characters. Spaces at the start and end do not count.'],
	[/^(memberEmail|email) must /, 'Enter a full email address, such as name@example.com.'],
	[
		/^memberFullname must /,
		'The full name needs 2–100 characters. Spaces at the start and end do not count.',
	],
	[
		/^memberNick (must|should) /,
		'Choose a username with 3–30 letters, numbers, underscores, periods or hyphens.',
	],
	[
		/^(each value in )?memberFavoriteDestinations must /,
		'Use up to 20 destinations with up to 100 characters each.',
	],
	[
		/^tourItinerary\.\d+\.(title|description) must /,
		'Each itinerary day needs a title with 2–120 characters and a description with 5–2,000 characters.',
	],
	[
		/^(each value in )?tour(Languages|Transportation|Meals|IncludedServices|ExcludedServices) must /,
		'A list is too long. Use up to 20 lines for languages, transportation and meals, up to 50 for services, and up to 100 characters per line.',
	],
	[
		/^(each value in |property )?[a-z][\w.]* (must|should) |^Bad Request$/,
		'Some details are missing or not valid. Check them and try again.',
	],
];
const clear = (message: string) => clearTexts.find(([pattern]) => pattern.test(message))?.[1] ?? message;
export function errorMessage(error: unknown): string {
	if (!error || typeof error !== 'object') return 'Something went wrong!';
	const api = error as APIError;
	const graphql = api.graphQLErrors?.[0];
	if (graphql) {
		switch (graphql.extensions?.code) {
			case 'UNAUTHENTICATED':
				// A failed sign-in, not an ended session.
				if (graphql.message === 'Invalid nickname or password!') return graphql.message;
				return 'Please login again.';
			case 'FORBIDDEN':
				if (graphql.message === 'This account is not available!') return clear(graphql.message);
				if (graphql.message === 'Published tours cannot be edited. Only their status can be changed.')
					return 'This tour is published, so it can no longer be edited.';
				return 'You do not have permission for this action.';
			case 'NOT_FOUND':
				if (graphql.message === 'This departure was moved or removed. Check the current dates.') return graphql.message;
				return 'This record is unavailable.';
			case 'CONFLICT':
				if (graphql.message === 'Nickname, email, or phone is already in use!') return graphql.message;
				if (
					graphql.message === 'The role or status of this member has changed. Check the current values and save again.'
				)
					return graphql.message;
				if (graphql.message === 'This entry has changed. Load the current version and try again.')
					return 'This entry has changed since you opened it. Copy your text, close this window and open the entry again.';
				if (graphql.message === 'This tour has changed. Check the current version and try again.')
					return 'This tour has changed since you opened it. Check the current version before you publish it.';
				if (graphql.message === 'Cannot resubmit a tour with confirmed bookings.')
					return 'This tour has confirmed bookings and cannot be resubmitted for approval.';
				if (graphql.message.startsWith('Cannot complete a tour ')) return graphql.message;
				return 'This record changed. Refresh and try again.';
			case 'INTERNAL_SERVER_ERROR':
				return 'Something went wrong!';
			default:
				return clear(graphql.message);
		}
	}
	if (api.networkError) return 'Unable to reach the server. Please retry.';
	return clear(api.message || 'Something went wrong!');
}
