import { Link } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { EmptyState } from '../components/ui.jsx';

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <EmptyState
      icon="🧭"
      title={t('error.NOT_FOUND')}
      action={
        <Link className="btn btn-primary" to="/">
          {t('nav.home')}
        </Link>
      }
    />
  );
}
