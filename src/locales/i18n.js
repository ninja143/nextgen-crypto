// material
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// i18next resources are embedded (English base + per-language overrides) instead
// of being fetched at runtime, so the bundle works without a locale server.
// `load: 'currentOnly'` means non-English strings fall back to the English
// base, with untranslated words left in place — safe for all 30 languages.
import resources from './resources';

i18n.use(initReactI18next).init({
  resources,
  lng: typeof window !== 'undefined' && localStorage.getItem('i18nextLng') ? localStorage.getItem('i18nextLng') : 'en',
  fallbackLng: 'en',
  supportedLngs: Object.keys(resources),
  load: 'currentOnly',
  interpolation: {
    escapeValue: false // react already safely escapes the strings returned by `t`
  },
  returnEmptyString: false
});

export default i18n;
