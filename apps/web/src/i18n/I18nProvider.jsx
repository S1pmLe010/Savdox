import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { messages } from './messages.js';
import { getTelegramLanguage } from '../lib/telegram.js';

const STORAGE_KEY = 'savdox.lang';
const I18nContext = createContext(null);

export function detectLanguage() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && messages[saved]) return saved;
  } catch {
    // localStorage can be unavailable in some webviews.
  }
  return getTelegramLanguage().toLowerCase().startsWith('ru') ? 'ru' : 'uz';
}

/** Looks up a key and fills {placeholders}. Falls back to Uzbek, then the key. */
export function translate(lang, key, vars) {
  const template = messages[lang]?.[key] ?? messages.uz[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

export function I18nProvider({ children, initialLang }) {
  const [lang, setLangState] = useState(() => initialLang ?? detectLanguage());

  const setLang = useCallback((next) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    document.documentElement.lang = next;
  }, []);

  const value = useMemo(() => {
    const t = (key, vars) => translate(lang, key, vars);
    /** Translated message for an ApiError (by code), else a generic text. */
    const errorText = (error) => {
      if (!error) return '';
      const key = `error.${error.code}`;
      return messages[lang]?.[key] ?? messages.uz[key] ?? t('error.generic');
    };
    return { lang, setLang, t, errorText };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside <I18nProvider>');
  return context;
}
