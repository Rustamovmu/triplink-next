import { useTranslation } from 'next-i18next';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useApolloClient, useMutation, useQuery, useReactiveVar } from '@apollo/client';
import { Alert, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import {
	CREATE_BOOKING,
	MY_BOOKINGS,
	TOUR_BOOKINGS,
	AGENT_BOOKINGS,
	PAY_BOOKING,
	CONFIRM_BOOKING,
	CANCEL_BOOKING,
	REJECT_BOOKING,
	COMPLETE_BOOKING,
	CREATE_REVIEW,
	MY_REVIEWS,
} from '../../../apollo/user/triplink';
import {
	ADMIN_BOOKINGS,
	ADMIN_REFUND,
	ADMIN_DECLINE_REFUND,
	ADMIN_EXPIRE,
	ADMIN_OPEN_DECISIONS,
	openDecisions,
} from '../../../apollo/admin/triplink';
import { memberVar } from '../../../apollo/store';
import { Booking, BookingStatus, OpenBooking, PaymentStatus, Tour, TourStatus, totalOf } from '../../types/triplink';
import { bookingActions, bookingCapacity } from '../../triplink/rules';
import { CardActions, displayDate, Pager, QueryState, reloadIfRefused, useAction, useCardActions } from './Common';
import { formatCurrency } from '../../triplink/locale';
// Reasons that the API writes itself. The reasons of members are shown as they were written.
const SYSTEM_REASONS = ['The tour was cancelled.', 'Expired unpaid booking after departure.'];
function OpenBookings({ bookings }: { bookings: OpenBooking[] }) {
	const { t } = useTranslation('common');
	return (
		<ul>
			{bookings.map((booking) => (
				<li key={booking._id}>
					{booking.bookingCode} · {booking.numberOfPeople} {t('people')} · {t(booking.bookingStatus)} /{' '}
					{t(booking.paymentStatus)}
				</li>
			))}
		</ul>
	);
}
export function BookingForm({ tour, onChanged }: { tour: Tour; onChanged: () => Promise<unknown> }) {
	const { t, i18n } = useTranslation('common');

	const member = useReactiveVar(memberVar);
	const [dateId, setDateId] = useState('');
	const [people, setPeople] = useState(1);
	const [created, setCreated] = useState<Booking | null>(null);
	const [create] = useMutation(CREATE_BOOKING);
	const action = useAction({ reveal: true });
	const confirmation = useRef<HTMLDivElement>(null);
	const maximum = bookingCapacity(tour, dateId);
	useEffect(() => {
		if (created) confirmation.current?.scrollIntoView({ block: 'nearest' });
	}, [created]);
	// Open bookings are only a hint, so nothing waits for them and their errors are not shown.
	const bookable = member?.memberType === 'USER' && tour.tourStatus === 'ACTIVE';
	const { data: mine, refetch } = useQuery(TOUR_BOOKINGS, {
		variables: { input: { page: 1, limit: 100, search: { tourId: tour._id } } },
		skip: !bookable,
		fetchPolicy: 'network-only',
	});
	const reloadMine = () => {
		refetch().catch(() => {});
	};
	useEffect(() => {
		if (!bookable) return;
		// The traveler can have booked in another tab.
		window.addEventListener('focus', reloadMine);
		return () => window.removeEventListener('focus', reloadMine);
	}, [bookable, refetch]); // eslint-disable-line react-hooks/exhaustive-deps
	// The new booking has its own message.
	const open = (mine?.result.list ?? []).filter(
		(booking) =>
			maximum > 0 &&
			booking.tourDateId === dateId &&
			['PENDING', 'CONFIRMED'].includes(booking.bookingStatus) &&
			booking._id !== created?._id,
	);
	if (!member)
		return (
			<Alert severity="info">
				<Link href={`/account/join?referrer=${encodeURIComponent('/tour/detail?id=' + tour._id)}`}>
					{t('Login to book this tour')}
				</Link>
			</Alert>
		);
	if (member.memberType !== 'USER') return null;
	if (tour.tourStatus !== 'ACTIVE')
		return (
			<Stack spacing={2}>
				{action.feedback}
				<Alert severity="info">{t('This tour is not available for booking.')}</Alert>
			</Stack>
		);
	return (
		<Stack
			component="form"
			spacing={2}
			onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
				e.preventDefault();
				setCreated(null);
				void action.run(
					() =>
						reloadIfRefused(async () => {
							if (!Number.isInteger(people) || people < 1 || people > maximum)
								throw new Error('Choose an available departure and valid group size.');
							const response = await create({
								variables: { input: { tourId: tour._id, tourDateId: dateId, numberOfPeople: people } },
							});
							setCreated(response.data?.result ?? null);
							reloadMine();
							await onChanged();
						}, onChanged),
					null,
				);
			}}
		>
			<Typography variant="h5">{t('Book this tour')}</Typography>
			<TextField
				select
				required
				label={t('Departure')}
				value={maximum ? dateId : ''}
				onChange={(e) => {
					setDateId(e.target.value);
					setPeople(1);
				}}
			>
				<MenuItem value="">{t('Choose departure')}</MenuItem>
				{tour.tourAvailableDates
					.filter((date) => bookingCapacity(tour, date._id) > 0)
					.map((date) => (
						<MenuItem key={date._id} value={date._id}>
							{displayDate(date.startDate, i18n.language)} · {date.availableSeats} {t('seats')}
						</MenuItem>
					))}
			</TextField>
			{open.length > 0 && (
				<Alert severity="info">
					{t('You already have an open booking for this departure.')}
					<OpenBookings bookings={open} />
					{t('Send another request only if you need more seats.')}{' '}
					<Link href="/mypage?category=myBookings">{t('My bookings')}</Link>
				</Alert>
			)}
			<TextField
				label={t('People')}
				type="number"
				required
				inputProps={{ min: 1, max: maximum || 1, step: 1 }}
				value={people}
				onChange={(e) => setPeople(Number(e.target.value))}
			/>
			<Typography>
				{t('Estimated total:')}{' '}
				{formatCurrency((tour.tourDiscountPrice ?? tour.tourPrice) * people, i18n.language, 'USD')}
				{t('. The backend confirms the final price.')}
			</Typography>
			{action.feedback}
			{created && (
				<Alert ref={confirmation} className="triplink-form-message" severity="success">
					{created.bookingCode}: {t(created.bookingStatus)} / {t(created.paymentStatus)}
					{t('. Seats are reserved after confirmation.')}{' '}
					<Link href="/mypage?category=myBookings">{t('My bookings')}</Link>
				</Alert>
			)}
			<Button type="submit" variant="contained" disabled={action.busy || !maximum}>
				{t('Request booking')}
			</Button>
		</Stack>
	);
}
function BookingRow({
	booking,
	action,
	refetch,
}: {
	booking: Booking;
	action: CardActions;
	refetch: () => Promise<unknown>;
}) {
	const { t, i18n } = useTranslation('common');

	const member = useReactiveVar(memberVar)!;
	const agentView = member.memberType === 'AGENT';
	const reasonText = (text: string) => (SYSTEM_REASONS.includes(text) ? t(text) : text);
	const client = useApolloClient();
	const [reason, setReason] = useState('');
	const [rating, setRating] = useState(5);
	const [comment, setComment] = useState('');
	const [reviewed, setReviewed] = useState<boolean | null>(null);
	const [reviewError, setReviewError] = useState<Error>();
	const [reviewAttempt, setReviewAttempt] = useState(0);
	const [pay] = useMutation(PAY_BOOKING);
	const [confirm] = useMutation(CONFIRM_BOOKING);
	const [cancel] = useMutation(CANCEL_BOOKING);
	const [reject] = useMutation(REJECT_BOOKING);
	const [complete] = useMutation(COMPLETE_BOOKING);
	const [refund] = useMutation(ADMIN_REFUND);
	const [declineRefund] = useMutation(ADMIN_DECLINE_REFUND);
	const [expire] = useMutation(ADMIN_EXPIRE);
	const [createReview] = useMutation(CREATE_REVIEW);
	const acts = bookingActions(booking, member.memberType);
	useEffect(() => {
		let active = true;
		setReviewed(null);
		setReviewError(undefined);
		if (!acts.review) return;
		void (async () => {
			try {
				let page = 1;
				while (true) {
					const { data } = await client.query({
						query: MY_REVIEWS,
						variables: { input: { page, limit: 100, search: { tourId: booking.tourId } } },
						fetchPolicy: 'network-only',
					});
					if (data.result.list.some((review) => review.bookingId === booking._id)) {
						if (active) setReviewed(true);
						break;
					}
					if (!data.result.list.length || page * 100 >= totalOf(data.result)) {
						if (active) setReviewed(false);
						break;
					}
					page++;
				}
			} catch (error) {
				if (active) setReviewError(error instanceof Error ? error : new Error('Something went wrong!'));
			}
		})();
		return () => {
			active = false;
		};
	}, [client, acts.review, booking._id, booking.tourId, member._id, reviewAttempt]);
	const reasonValid = reason.trim().length >= 3 && reason.trim().length <= 500;
	const finish = async () => {
		await refetch();
		await client.refetchQueries({
			include: [
				'TOUR',
				'TOURS',
				'AGENT_TOURS',
				'ADMIN_TOURS',
				'MY_REVIEWS',
				'TOUR_REVIEWS',
				'PUBLIC_AGENT_REVIEWS',
				'MEMBER',
			],
		});
	};
	return (
		<Card variant="outlined" className={agentView ? 'triplink-booking-card' : undefined}>
			<CardContent>
				<Stack spacing={2}>
					{agentView ? (
						<>
							<div className="triplink-booking-card__heading">
								<h3>{booking.tourData?.tourTitle ?? t('Tour unavailable')}</h3>
								<p>
									{t('Booking reference')} <strong>{booking.bookingCode}</strong>
								</p>
							</div>
							<div className="triplink-booking-card__badges">
								<span className="triplink-status-badge" data-status={booking.bookingStatus}>
									{t('Booking status')}: {t(booking.bookingStatus)}
								</span>
								<span className="triplink-status-badge" data-status={booking.paymentStatus}>
									{t('Payment status')}: {t(booking.paymentStatus)}
								</span>
							</div>
							<dl className="triplink-booking-card__details">
								<div>
									<dt>{t('Departure')}</dt>
									<dd>{displayDate(booking.selectedDate, i18n.language)}</dd>
								</div>
								<div>
									<dt>{t('Return')}</dt>
									<dd>{displayDate(booking.selectedEndDate, i18n.language)}</dd>
								</div>
								<div>
									<dt>{t('Travelers')}</dt>
									<dd>{booking.numberOfPeople}</dd>
								</div>
								<div>
									<dt>{t('Unit price:')}</dt>
									<dd>
										{booking.unitPrice.toLocaleString(
											i18n.language === 'kr' ? 'ko-KR' : i18n.language === 'uz' ? 'uz-UZ' : i18n.language,
											{ style: 'currency', currency: 'USD' },
										)}
									</dd>
								</div>
								<div className="triplink-booking-card__total">
									<dt>{t('Total')}</dt>
									<dd>
										{booking.totalPrice.toLocaleString(
											i18n.language === 'kr' ? 'ko-KR' : i18n.language === 'uz' ? 'uz-UZ' : i18n.language,
											{ style: 'currency', currency: 'USD' },
										)}
									</dd>
								</div>
							</dl>
							<dl className="triplink-booking-card__references">
								<div>
									<dt>{t('Payment reference')}</dt>
									<dd>{booking.paymentReference ?? '—'}</dd>
								</div>
								<div>
									<dt>{t('Refund reference')}</dt>
									<dd>{booking.refundReference ?? '—'}</dd>
								</div>
							</dl>
						</>
					) : (
						<>
							<Typography variant="h6">
								{booking.bookingCode} · {booking.tourData?.tourTitle ?? t('Tour unavailable')}
							</Typography>
							<Typography>
								{t(booking.bookingStatus)} / {t(booking.paymentStatus)} · {booking.numberOfPeople} {t('people')}
							</Typography>
							<Typography>
								{displayDate(booking.selectedDate, i18n.language)} →{' '}
								{displayDate(booking.selectedEndDate, i18n.language)}
							</Typography>
							<Typography>
								{t('Unit price:')} {formatCurrency(booking.unitPrice, i18n.language, 'USD')} {t('· Total:')}{' '}
								{formatCurrency(booking.totalPrice, i18n.language, 'USD')}
							</Typography>
							<Typography>
								{t('Payment:')} {booking.paymentReference ?? '—'} {t('· Refund:')} {booking.refundReference ?? '—'}
							</Typography>
						</>
					)}
					{booking.cancellationReason && (
						<Typography>
							{t('Cancellation:')} {reasonText(booking.cancellationReason)}
						</Typography>
					)}
					{booking.rejectionReason && (
						<Typography>
							{t('Rejection:')} {booking.rejectionReason}
						</Typography>
					)}
					{booking.refundReason && (
						<Typography>
							{t('Refund:')} {reasonText(booking.refundReason)}
						</Typography>
					)}
					{/* A refund that follows later replaces the declined decision. */}
					{booking.refundDeclineReason && booking.paymentStatus !== 'REFUNDED' && (
						<Typography>
							{t('Refund declined:')} {booking.refundDeclineReason}
						</Typography>
					)}
					{acts.refundPending && (
						<Alert severity="warning">{t('The tour was cancelled. An admin decides about the refund.')}</Alert>
					)}
					{acts.departureGone && (
						<Alert severity="warning">
							{t(
								'The booked departure was moved or removed, so the agent can no longer confirm this booking. You can cancel it below.',
							)}
						</Alert>
					)}
					{acts.confirm && !!booking.otherOpenBookings?.length && (
						<Alert severity="warning">
							{t('Other open bookings of this traveler for this departure:')}
							<OpenBookings bookings={booking.otherOpenBookings} />
							{t('This can be intended, because travelers cannot add people to a booking.')}
						</Alert>
					)}
					{(acts.cancel || acts.reject || acts.refund) && (
						<TextField
							label={t('Reason (3–500 characters)')}
							value={reason}
							onChange={(e) => setReason(e.target.value)}
							inputProps={{ maxLength: 500 }}
							multiline
						/>
					)}
					<Stack direction="row" flexWrap="wrap" gap={1} className="triplink-booking-card__actions">
						{acts.pay && (
							<Button
								disabled={action.busy}
								onClick={() =>
									void action.ask(t('Simulate payment for this booking?'), async () => {
										await pay({ variables: { bookingId: booking._id } });
										await finish();
									})
								}
							>
								{t('Simulate payment')}
							</Button>
						)}
						{acts.confirm && (
							<Button
								variant={agentView ? 'contained' : 'text'}
								disabled={action.busy}
								onClick={() =>
									void action.run(async () => {
										await confirm({ variables: { bookingId: booking._id } });
										await finish();
									})
								}
							>
								{t('Confirm and reserve seats')}
							</Button>
						)}
						{acts.cancel && (
							<Button
								disabled={action.busy || !reasonValid}
								onClick={() =>
									void action.run(async () => {
										await cancel({
											variables: { input: { bookingId: booking._id, cancellationReason: reason.trim() } },
										});
										await finish();
									})
								}
							>
								{t('Cancel unpaid booking')}
							</Button>
						)}
						{acts.reject && (
							<Button
								variant={agentView ? 'outlined' : 'text'}
								className={agentView ? 'triplink-danger-action' : undefined}
								disabled={action.busy || !reasonValid}
								onClick={() =>
									void action.run(async () => {
										await reject({ variables: { input: { bookingId: booking._id, rejectionReason: reason.trim() } } });
										await finish();
									})
								}
							>
								{t('Reject')}
							</Button>
						)}
						{acts.complete && (
							<Button
								variant={agentView ? 'contained' : 'text'}
								disabled={action.busy}
								onClick={() =>
									void action.run(async () => {
										await complete({ variables: { bookingId: booking._id } });
										await finish();
									})
								}
							>
								{t('Complete trip')}
							</Button>
						)}
						{acts.expire && (
							<Button
								disabled={action.busy}
								onClick={() =>
									void action.run(async () => {
										await expire({ variables: { bookingId: booking._id } });
										await finish();
									})
								}
							>
								{t('Expire unpaid booking')}
							</Button>
						)}
						{acts.refund && (
							<Button
								disabled={action.busy || !reasonValid}
								onClick={() =>
									void action.ask(t('Simulate refund for this booking?'), async () => {
										await refund({ variables: { input: { bookingId: booking._id, refundReason: reason.trim() } } });
										await finish();
									})
								}
							>
								{t('Simulate refund')}
							</Button>
						)}
						{acts.declineRefund && (
							<Button
								disabled={action.busy || !reasonValid}
								onClick={() =>
									void action.ask(
										t('Decline the refund for this booking? The booking will be completed and stay paid.'),
										async () => {
											await declineRefund({
												variables: { input: { bookingId: booking._id, declineReason: reason.trim() } },
											});
											await finish();
										},
									)
								}
							>
								{t('Decline refund')}
							</Button>
						)}
					</Stack>
					{acts.review && (
						<QueryState
							loading={reviewed === null && !reviewError}
							error={reviewError}
							retry={() => setReviewAttempt((value) => value + 1)}
						>
							<></>
						</QueryState>
					)}
					{acts.review && reviewed === true && <Link href="/mypage?category=myReviews">{t('My reviews')}</Link>}
					{acts.review && reviewed === false && (
						<Stack spacing={1}>
							<Typography variant="h6">{t('Review completed trip')}</Typography>
							<TextField select label={t('Rating')} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
								{[1, 2, 3, 4, 5].map((value) => (
									<MenuItem value={value} key={value}>
										{t(String(value))}
									</MenuItem>
								))}
							</TextField>
							<TextField
								label={t('Review (3–2000 characters)')}
								multiline
								value={comment}
								onChange={(e) => setComment(e.target.value)}
								inputProps={{ maxLength: 2000 }}
							/>
							<Button
								disabled={action.busy || comment.trim().length < 3}
								onClick={() =>
									void action.run(async () => {
										await createReview({
											variables: {
												input: { bookingId: booking._id, reviewRating: rating, reviewComment: comment.trim() },
											},
										});
										setReviewed(true);
										await finish();
									})
								}
							>
								{t('Publish review')}
							</Button>
						</Stack>
					)}
					{action.feedback}
				</Stack>
			</CardContent>
		</Card>
	);
}
function StatusFilter<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T | '';
	options: T[];
	onChange: (value: T | '') => void;
}) {
	const { t } = useTranslation('common');
	return (
		<TextField
			select
			label={label}
			value={value}
			SelectProps={{ displayEmpty: true }}
			InputLabelProps={{ shrink: true }}
			onChange={(e) => onChange(e.target.value as T | '')}
		>
			<MenuItem value="">{t('All')}</MenuItem>
			{options.map((option) => (
				<MenuItem key={option} value={option}>
					{t(String(option))}
				</MenuItem>
			))}
		</TextField>
	);
}
// decisions: an admin starts with the bookings that wait for a refund decision.
export function BookingsPanel({ admin = false, decisions: waiting = false }: { admin?: boolean; decisions?: boolean }) {
	const { t } = useTranslation('common');

	const member = useReactiveVar(memberVar);
	const [page, setPage] = useState(1);
	const [status, setStatus] = useState<BookingStatus | ''>(waiting ? openDecisions.bookingStatus : '');
	const [payment, setPayment] = useState<PaymentStatus | ''>(waiting ? openDecisions.paymentStatus : '');
	const [tourStatus, setTourStatus] = useState<TourStatus | ''>(waiting ? openDecisions.tourStatus : '');
	function show(booking: BookingStatus | '', paid: PaymentStatus | '', tour: TourStatus | '') {
		setStatus(booking);
		setPayment(paid);
		setTourStatus(tour);
		setPage(1);
	}
	const query = useQuery(admin ? ADMIN_BOOKINGS : member?.memberType === 'AGENT' ? AGENT_BOOKINGS : MY_BOOKINGS, {
		variables: {
			input: {
				page,
				limit: 12,
				search: {
					...(status ? { bookingStatus: status } : {}),
					...(payment ? { paymentStatus: payment } : {}),
					...(tourStatus ? { tourStatus } : {}),
				},
			},
		},
		skip: !member,
		fetchPolicy: 'network-only',
		notifyOnNetworkStatusChange: true,
	});
	const decisions = useQuery(ADMIN_OPEN_DECISIONS, {
		variables: { input: { page: 1, limit: 1, search: openDecisions } },
		skip: !admin || member?.memberType !== 'ADMIN',
		fetchPolicy: 'cache-and-network',
	});
	const open = totalOf(decisions.data?.result);
	// The number is only a hint, so nothing waits for it and its errors are not shown. The admin menu gets it as well.
	const recount = () => {
		if (admin) decisions.refetch().catch(() => {});
	};
	const reload = () => {
		recount();
		return query.refetch();
	};
	const list = query.data?.result.list ?? [];
	const actions = useCardActions(
		list.map((booking) => booking._id),
		[page, status, payment, tourStatus].join(),
		reload,
	);
	return (
		<Stack spacing={2} className={!admin && member?.memberType === 'AGENT' ? 'triplink-bookings' : undefined}>
			<Alert severity="info">
				{t('Payments and refunds are simulated. Booking status and payment status are independent.')}
			</Alert>
			<Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} className="triplink-bookings__filters">
				<StatusFilter
					label={t('Booking status')}
					value={status}
					options={['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED']}
					onChange={(value) => show(value, payment, tourStatus)}
				/>
				<StatusFilter
					label={t('Payment status')}
					value={payment}
					options={['UNPAID', 'PAID', 'REFUNDED']}
					onChange={(value) => show(status, value, tourStatus)}
				/>
				{admin && (
					<StatusFilter
						label={t('Tour status')}
						value={tourStatus}
						options={['DRAFT', 'PENDING', 'ACTIVE', 'SOLD_OUT', 'COMPLETED', 'CANCELLED']}
						onChange={(value) => show(status, payment, value)}
					/>
				)}
			</Stack>
			{admin && (
				<Button
					variant="outlined"
					sx={{
						alignSelf: 'flex-start',
						minHeight: 44,
						borderColor: '#97bcb6',
						'&:hover': { borderColor: '#6faba2', bgcolor: '#edf6f3' },
					}}
					onClick={() => {
						show(openDecisions.bookingStatus, openDecisions.paymentStatus, openDecisions.tourStatus);
						recount();
					}}
				>
					{t('Show open refund decisions')}
					{open > 0 && ` (${open})`}
				</Button>
			)}
			{actions.above}
			{/* While a list reloads after an action, its cards and their messages stay in place. */}
			<QueryState
				loading={query.loading && !query.data}
				error={query.error}
				empty={!list.length}
				retry={() => query.refetch()}
			>
				{list.map((booking) => (
					<BookingRow key={booking._id} booking={booking} action={actions.card(booking._id)} refetch={reload} />
				))}
			</QueryState>
			<Pager page={page} total={totalOf(query.data?.result)} onChange={setPage} />
		</Stack>
	);
}
