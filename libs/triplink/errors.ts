type APIError = {
	graphQLErrors?: { message: string; extensions?: { code?: string } }[];
	networkError?: unknown;
	message?: string;
};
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
				return 'You do not have permission for this action.';
			case 'NOT_FOUND':
				return 'This record is unavailable.';
			case 'CONFLICT':
				if (graphql.message === 'Nickname, email, or phone is already in use!') return graphql.message;
				if (graphql.message === 'Cannot resubmit a tour with confirmed bookings.')
					return 'This tour has confirmed bookings and cannot be resubmitted for approval.';
				return 'This record changed. Refresh and try again.';
			case 'INTERNAL_SERVER_ERROR':
				return 'Something went wrong!';
			default:
				if (graphql.message === 'Please provide jpg, jpeg or png images!')
					return 'A selected file is not a real JPEG or PNG image, or its name has the wrong ending. Choose another file.';
				if (graphql.message.startsWith('articleTitle must be '))
					return 'The title needs 3–50 characters. Spaces at the start and end do not count.';
				return graphql.message;
		}
	}
	if (api.networkError) return 'Unable to reach the server. Please retry.';
	return api.message || 'Something went wrong!';
}
