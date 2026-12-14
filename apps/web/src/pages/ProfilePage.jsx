import { useState } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { LANGUAGES } from '../i18n/messages.js';
import { useMe, useUpdateMe } from '../hooks/queries.js';
import { Button, Field, Page, QueryView } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';

function PhoneForm({ initial }) {
  const { t, errorText } = useI18n();
  const toast = useToast();
  const update = useUpdateMe();
  const [phone, setPhone] = useState(initial ?? '');
  const normalized = phone.replace(/[\s()-]/g, '');
  const valid = normalized === '' || /^\+?[0-9]{7,15}$/.test(normalized);

  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        update.mutate(
          { phone: normalized || null },
          { onSuccess: () => toast(t('common.saved')), onError: (error) => toast(errorText(error), 'error') },
        );
      }}
    >
      <Field label={t('profile.phone')} hint={t('profile.phoneHint')} error={valid ? null : t('error.VALIDATION_ERROR')}>
        {(id) => <input id={id} type="tel" inputMode="tel" placeholder="+998901234567" value={phone} onChange={(e) => setPhone(e.target.value)} />}
      </Field>
      <Button type="submit" variant="secondary" busy={update.isPending} disabled={!valid || normalized === (initial ?? '')}>
        {t('common.save')}
      </Button>
    </form>
  );
}

export function ProfilePage() {
  const { t, lang, setLang } = useI18n();
  const me = useMe();
  return (
    <Page title={t('profile.title')}>
      <QueryView query={me}>
        {({ user, permissions }) => (
          <>
            <div className="profile-head">
              {user.photoUrl ? <img className="avatar" src={user.photoUrl} alt="" /> : <div className="avatar avatar-empty">👤</div>}
              <div>
                <h2>{[user.firstName, user.lastName].filter(Boolean).join(' ')}</h2>
                {user.username && <p className="hint">@{user.username}</p>}
              </div>
            </div>

            <PhoneForm initial={user.phone} />

            <div className="card">
              <p className="label">{t('profile.language')}</p>
              <div className="segmented" role="radiogroup" aria-label={t('profile.language')}>
                {LANGUAGES.map((l) => (
                  <button key={l.code} type="button" role="radio" aria-checked={lang === l.code} className={lang === l.code ? 'active' : ''} onClick={() => setLang(l.code)}>
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <Link to="/seller" className="card menu-link">
              <span>
                🏪 <strong>{t('profile.seller')}</strong>
                <br />
                <span className="hint small">{t('profile.sellerHint')}</span>
              </span>
              <span aria-hidden="true">›</span>
            </Link>
            {permissions.isAdmin && (
              <Link to="/admin" className="card menu-link">
                <span>
                  🛡️ <strong>{t('profile.admin')}</strong>
                </span>
                <span aria-hidden="true">›</span>
              </Link>
            )}
          </>
        )}
      </QueryView>
    </Page>
  );
}
