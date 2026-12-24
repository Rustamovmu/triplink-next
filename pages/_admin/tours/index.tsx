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
import { OwnedTours } from '../../../libs/components/triplink/TourManagement';
function AdminTours() {
	const { t } = useTranslation('common');
	const router = useRouter();
	const pending = router.query.status === 'PENDING';
	return (
		<Access roles={['ADMIN']}>
			<Frame title={t('Tour publication')}>
				{/* The dashboard links to the waiting tours. A new address starts the list again. */}
				{router.isReady && <OwnedTours key={String(pending)} admin initialStatus={pending ? 'PENDING' : ''} />}
			</Frame>
		</Access>
	);
}
export default withAdminLayout(AdminTours);
