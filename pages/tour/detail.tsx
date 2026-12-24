import withLayoutBasic from '../../libs/components/layout/LayoutBasic';
import TourDetail from '../../libs/components/triplink/TourDetail';
import { serverSideTranslations } from '../../libs/triplink/serverSideTranslations';
export const getStaticProps = async ({ locale }: { locale: string }) => ({
	props: { ...(await serverSideTranslations(locale, ['common'])) },
});
export default withLayoutBasic(TourDetail);
