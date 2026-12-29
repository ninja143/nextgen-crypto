import * as MUILocales from '@mui/material/locale';

// 30 supported languages. `systemValue` is the matching MUI locale object so
// Material components (pickers, tables, dates) follow the selected language.

export const LANGS = [
  { label: 'English', value: 'en', systemValue: MUILocales.enUS, icon: '/static/icons/ic_flag_en.svg' },
  { label: 'Deutsch', value: 'de', systemValue: MUILocales.deDE, icon: '/static/icons/ic_flag_de.svg' },
  { label: 'Fran\u00e7ais', value: 'fr', systemValue: MUILocales.frFR, icon: '/static/icons/ic_flag_fr.svg' },
  { label: 'Espa\u00f1ol', value: 'es', systemValue: MUILocales.esES },
  { label: 'Portugu\u00eas', value: 'pt', systemValue: MUILocales.ptBR },
  { label: '\u0420\u0443\u0441\u0441\u043a\u0438\u0439', value: 'ru', systemValue: MUILocales.ruRU },
  { label: '日本語', value: 'ja', systemValue: MUILocales.jaJP },
  { label: '한국어', value: 'ko', systemValue: MUILocales.koKR, icon: '/static/icons/ic_flag_kr.svg' },
  { label: '简体中文', value: 'zh', systemValue: MUILocales.zhCN },
  { label: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', value: 'ar', systemValue: MUILocales.arSA, rtl: true },
  { label: 'עברית', value: 'he', systemValue: MUILocales.heIL, rtl: true },
  { label: 'हिन्दी', value: 'hi', systemValue: MUILocales.hiIN },
  { label: 'Bahasa Indonesia', value: 'id', systemValue: MUILocales.idID },
  { label: 'Italiano', value: 'it', systemValue: MUILocales.itIT },
  { label: 'Polski', value: 'pl', systemValue: MUILocales.plPL },
  { label: 'T\u00fcrk\u00e7e', value: 'tr', systemValue: MUILocales.trTR },
  { label: 'Ti\u1ec7ng Vi\u1ec7t', value: 'vi', systemValue: MUILocales.viVN },
  { label: 'ไทย', value: 'th', systemValue: MUILocales.thTH },
  { label: 'Nederlands', value: 'nl', systemValue: MUILocales.nlNL },
  { label: 'Svenska', value: 'sv', systemValue: MUILocales.svSE },
  { label: 'Dansk', value: 'da', systemValue: MUILocales.daDK },
  { label: 'Norsk', value: 'no', systemValue: MUILocales.nbNO },
  { label: 'Suomi', value: 'fi', systemValue: MUILocales.fiFI },
  { label: 'Українська', value: 'uk', systemValue: MUILocales.ukUA },
  { label: 'Română', value: 'ro', systemValue: MUILocales.roRO },
  { label: '\u010c\u011b\u0161tina', value: 'cs', systemValue: MUILocales.csCZ },
  { label: 'Ελληνικά', value: 'el', systemValue: MUILocales.elGR },
  { label: 'Български', value: 'bg', systemValue: MUILocales.bgBG },
  { label: '\u0641\u0627\u0631\u0633\u06cc', value: 'fa', systemValue: MUILocales.faIR, rtl: true },
  { label: 'বাংলা', value: 'bn', systemValue: MUILocales.bnBD }
];

export const RTL_LANGS = LANGS.filter((l) => l.rtl).map((l) => l.value);

export const getLanguageDirection = (lng) => (RTL_LANGS.includes(lng) ? 'rtl' : 'ltr');
