import { useId } from 'react';
import { useI18n } from '../i18n/I18nProvider.jsx';
import { discountPercent, formatMoney } from '../lib/format.js';

export function Page({ title, actions, children }) {
  return (
    <main className="page">
      {title && (
        <header className="page-header">
          <h1>{title}</h1>
          {actions && <div className="page-actions">{actions}</div>}
        </header>
      )}
      {children}
    </main>
  );
}

export function Section({ title, action, children }) {
  return (
    <section className="section">
      {(title || action) && (
        <div className="section-head">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Spinner({ label }) {
  const { t } = useI18n();
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="hint">{label ?? t('common.loading')}</span>
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const { t, errorText } = useI18n();
  return (
    <div className="state" role="alert">
      <p>{errorText(error)}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ icon = '🛍️', title, hint, action }) {
  return (
    <div className="state empty">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <p className="empty-title">{title}</p>
      {hint && <p className="hint">{hint}</p>}
      {action}
    </div>
  );
}

/** Renders query states; children is a render function receiving data. */
export function QueryView({ query, children, empty }) {
  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (empty && empty(query.data)) return empty.view ?? null;
  return children(query.data);
}

export function Button({ variant = 'primary', block, busy, children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`btn btn-${variant}${block ? ' btn-block' : ''} ${className}`}
      disabled={busy || props.disabled}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy ? <span className="spinner spinner-sm" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function Price({ price, oldPrice, size }) {
  const { lang } = useI18n();
  const discount = discountPercent(price, oldPrice);
  return (
    <span className={`price${size ? ` price-${size}` : ''}`}>
      <span className="price-now">{formatMoney(price, lang)}</span>
      {discount > 0 && (
        <>
          <s className="price-old">{formatMoney(oldPrice, lang)}</s>
          <span className="badge badge-sale">−{discount}%</span>
        </>
      )}
    </span>
  );
}

const STATUS_TONE = {
  pending: 'warn',
  confirmed: 'info',
  preparing: 'info',
  delivering: 'info',
  ready_for_pickup: 'info',
  completed: 'ok',
  cancelled: 'danger',
  active: 'ok',
  suspended: 'danger',
  draft: 'muted',
  archived: 'muted',
};

export function StatusBadge({ status, kind = 'status' }) {
  const { t } = useI18n();
  return <span className={`badge badge-${STATUS_TONE[status] ?? 'muted'}`}>{t(`${kind}.${status}`)}</span>;
}

export function Field({ label, hint, error, children, optional }) {
  const id = useId();
  const { t } = useI18n();
  return (
    <div className={`field${error ? ' field-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="hint"> ({t('common.optional')})</span>}
      </label>
      {typeof children === 'function' ? children(id) : children}
      {error ? <p className="field-message">{error}</p> : hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function QuantityStepper({ value, min = 1, max, onChange, disabled }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="−" disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span aria-live="polite">{value}</span>
      <button type="button" aria-label="+" disabled={disabled || (max !== undefined && value >= max)} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

export function Thumb({ src, alt, size = 'md' }) {
  return src ? (
    <img className={`thumb thumb-${size}`} src={src} alt={alt ?? ''} loading="lazy" />
  ) : (
    <div className={`thumb thumb-${size} thumb-empty`} aria-hidden="true">
      📦
    </div>
  );
}

export function Notice({ tone = 'info', children }) {
  return <div className={`notice notice-${tone}`}>{children}</div>;
}
