import { Booking, Tour, Role } from '../types/triplink';
export function bookingActions(booking: Booking, role: Role, now = Date.now()) {
	const future = new Date(booking.selectedDate).getTime() > now;
	const active = booking.tourData && ['ACTIVE', 'SOLD_OUT'].includes(booking.tourData.tourStatus);
	const unpaid = booking.paymentStatus === 'UNPAID';
	const pending = booking.bookingStatus === 'PENDING';
	const confirmed = booking.bookingStatus === 'CONFIRMED';
	const completed = booking.bookingStatus === 'COMPLETED';
	const paid = booking.paymentStatus === 'PAID';
	const departure = booking.tourData?.tourAvailableDates.find((date) => date._id === booking.tourDateId);
	const end = booking.selectedEndDate ?? departure?.endDate;
	const ended = Boolean(end) && new Date(end!).getTime() <= now;
	// Other open bookings end together with a cancelled tour.
	const refundPending = confirmed && paid && booking.tourData?.tourStatus === 'CANCELLED';
	return {
		// A moved or removed departure never gets its ID back, so the booking can no longer be confirmed.
		departureGone: role === 'USER' && pending && unpaid && future && Boolean(booking.tourData) && !departure,
		refundPending,
		cancel: role === 'USER' && unpaid && future && (pending || confirmed),
		pay: role === 'USER' && unpaid && future && confirmed && Boolean(active),
		confirm: role === 'AGENT' && pending && unpaid && future && booking.tourData?.tourStatus === 'ACTIVE',
		reject: role === 'AGENT' && pending && unpaid,
		complete: role === 'AGENT' && confirmed && paid && Boolean(active) && ended,
		expire: role === 'ADMIN' && unpaid && !future && (pending || confirmed),
		refund:
			role === 'ADMIN' &&
			paid &&
			((confirmed &&
				(future
					? Boolean(active) || booking.tourData?.tourStatus === 'CANCELLED'
					: booking.tourData?.tourStatus === 'CANCELLED')) ||
				(completed && booking.tourData?.tourStatus === 'CANCELLED')),
		declineRefund: role === 'ADMIN' && refundPending && ended,
		review: role === 'USER' && completed && paid,
	};
}
export function bookingCapacity(tour: Tour, dateId: string, now = Date.now()) {
	const date = tour.tourAvailableDates.find((item) => item._id === dateId);
	if (tour.tourStatus !== 'ACTIVE' || !date || new Date(date.startDate).getTime() <= now) return 0;
	return Math.min(100, date.availableSeats, tour.tourAvailableSeats, tour.tourMaxGroupSize);
}
