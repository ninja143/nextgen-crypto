import { useTranslation } from 'react-i18next';
import { LANGS } from '../locales/langs';

// ----------------------------------------------------------------------

export default function useLocales() {
  const { i18n, t: translate } = useTranslation();
  const currentLang = LANGS.find((_lang) => _lang.value === i18n.language) || LANGS[0];

  const handleChangeLanguage = (newlang) => {
    localStorage.setItem('i18nextLng', newlang);
    i18n.changeLanguage(newlang);
  };

  return {
    onChangeLang: handleChangeLanguage,
    translate,
    currentLang,
    allLang: LANGS
  };
}
