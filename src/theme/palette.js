import { alpha } from '@mui/material/styles';

// ----------------------------------------------------------------------

function createGradient(color1, color2) {
  return `linear-gradient(to bottom, ${color1}, ${color2})`;
}

// Ledger palette: warm paper, deep slate ink, teal-pine accent
const GREY = {
  0: '#FFFFFF',
  100: '#FAFAF8',
  200: '#F1F0EC',
  300: '#E4E1DA',
  400: '#C7C4BC',
  500: '#96948C',
  600: '#6B6A64',
  700: '#474643',
  800: '#23262E',
  900: '#0E1621',
  500_8: alpha('#96948C', 0.08),
  500_12: alpha('#96948C', 0.12),
  500_16: alpha('#96948C', 0.16),
  500_24: alpha('#96948C', 0.24),
  500_32: alpha('#96948C', 0.32),
  500_48: alpha('#96948C', 0.48),
  500_56: alpha('#96948C', 0.56),
  500_80: alpha('#96948C', 0.8)
};

const PRIMARY = {
  lighter: '#D9ECE8',
  light: '#3D8A80',
  main: '#0F5C55',
  dark: '#0A4440',
  darker: '#062E2B',
  contrastText: '#fff'
};
const SECONDARY = {
  lighter: '#DCE4EC',
  light: '#7A99B8',
  main: '#3E5C76',
  dark: '#2A4258',
  darker: '#1B2E3F',
  contrastText: '#fff'
};
const INFO = {
  lighter: '#DCEAF4',
  light: '#8FB3CC',
  main: '#4A7FA5',
  dark: '#33608A',
  darker: '#1F4064',
  contrastText: '#fff'
};
const SUCCESS = {
  lighter: '#DFF2EA',
  light: '#58B98F',
  main: '#0E8A5F',
  dark: '#0A6B48',
  darker: '#064931',
  contrastText: '#fff'
};
const WARNING = {
  lighter: '#F5E8CF',
  light: '#DDA94E',
  main: '#B7791F',
  dark: '#8A5A14',
  darker: '#5C3C0C',
  contrastText: '#fff'
};
const ERROR = {
  lighter: '#F6DEDA',
  light: '#E39B93',
  main: '#C9463B',
  dark: '#9A332B',
  darker: '#6B211B',
  contrastText: '#fff'
};

const GRADIENTS = {
  primary: createGradient(PRIMARY.light, PRIMARY.main),
  info: createGradient(INFO.light, INFO.main),
  success: createGradient(SUCCESS.light, SUCCESS.main),
  warning: createGradient(WARNING.light, WARNING.main),
  error: createGradient(ERROR.light, ERROR.main)
};

const CHART_COLORS = {
  violet: ['#7A6AAE', '#9C8EC4', '#C4B8DE', '#E8E2F2'],
  blue: ['#4A7FA5', '#8FB3CC', '#C4DCEC', '#E8F2F8'],
  green: ['#0E8A5F', '#58B98F', '#A3D8C2', '#DFF2EA'],
  yellow: ['#B7791F', '#DDA94E', '#EDCB98', '#F5E8CF'],
  red: ['#C9463B', '#E39B93', '#F0C7C2', '#F6DEDA']
};

const COMMON = {
  common: { black: '#0E1621', white: '#fff' },
  primary: { ...PRIMARY },
  secondary: { ...SECONDARY },
  info: { ...INFO },
  success: { ...SUCCESS },
  warning: { ...WARNING },
  error: { ...ERROR },
  grey: GREY,
  gradients: GRADIENTS,
  divider: '#E4E1DA',
  chart: CHART_COLORS,
  action: {
    hover: GREY[500_8],
    selected: GREY[500_16],
    disabled: GREY[500_80],
    disabledBackground: GREY[500_24],
    focus: GREY[500_24],
    hoverOpacity: 0.08,
    disabledOpacity: 0.48
  }
};

const palette = {
  light: {
    ...COMMON,
    text: { primary: GREY[800], secondary: GREY[600], disabled: GREY[500] },
    background: { paper: '#FFFFFF', default: '#FAFAF8', neutral: GREY[200], warning: WARNING.dark },
    action: { active: GREY[600], ...COMMON.action }
  },
  dark: {
    ...COMMON,
    text: { primary: '#FFFFFF', secondary: GREY[400], disabled: GREY[600] },
    background: { paper: GREY[800], default: GREY[900], neutral: GREY[500_16], warning: WARNING.light },
    action: { active: GREY[500], ...COMMON.action }
  }
};

export default palette;
