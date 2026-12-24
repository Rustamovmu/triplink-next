import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from '../../../libs/triplink/serverSideTranslations';
export const getStaticProps = async ({ locale }: { locale: string }) => ({
	props: { ...(await serverSideTranslations(locale, ['common'])) },
});
import React from 'react';
import { useRouter } from 'next/router';
import withAdminLayout from '../../../libs/components/layout/LayoutAdmin';
import { Access } from '../../../libs/components/triplink/Session';
import { Frame } from '../../../libs/components/triplink/Common';
import { BookingsPanel } from '../../../libs/components/triplink/Bookings';
function Page() {
	const { t } = useTranslation('common');
	const router = useRouter();
	const decisions = router.query.decisions === 'open';
	return (
		<Access roles={['ADMIN']}>
			<Frame title={t('Bookings')}>
				{/* The dashboard links to the open refund decisions. A new address starts the list again. */}
				{router.isReady && <BookingsPanel key={String(decisions)} admin decisions={decisions} />}
			</Frame>
		</Access>
	);
}
export default withAdminLayout(Page);
