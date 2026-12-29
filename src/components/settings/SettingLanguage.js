import PropTypes from 'prop-types';
// material
import { Stack, Typography, Box, Avatar } from '@mui/material';
// hooks
import useLocales from '../../hooks/useLocales';

// ----------------------------------------------------------------------

export default function SettingLanguage() {
  const { currentLang, onChangeLang, allLang } = useLocales();

  return (
    <Stack spacing={0.5}>
      <Typography variant="body2" sx={{ px: 1, py: 0.5, color: 'text.secondary' }}>
        {allLang.length} languages supported — RTL layouts are applied automatically.
      </Typography>

      <Stack direction="row" spacing={1} sx={{ px: 1, py: 1 }}>
        <Avatar alt={currentLang.label} src={currentLang.icon} sx={{ width: 40, height: 40 }} />
        <Box>
          <Typography variant="subtitle2" noWrap sx={{ maxWidth: 180 }}>
            {currentLang.label}
          </Typography>
        </Box>
      </Stack>

      <Stack spacing={1.5} sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center' }}>
        {allLang.map((lang) => (
          <SettingLanguageOption key={lang.value} lang={lang} currentLang={currentLang} onChangeLang={onChangeLang} />
        ))}
      </Stack>
    </Stack>
  );
}

// ----------------------------------------------------------------------

function SettingLanguageOption({ lang, currentLang, onChangeLang }) {
  const selected = currentLang.value === lang.value;

  return (
    <Stack
      onClick={() => onChangeLang(lang.value)}
      sx={{
        width: 48,
        height: 48,
        p: 0.75,
        borderRadius: 1.5,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: (theme) => `1px solid ${theme.palette.divider}`,
        bgcolor: selected ? 'action.selected' : 'transparent',
        ...(selected && { border: (theme) => `1px solid ${theme.palette.primary.main}` })
      }}
    >
      {lang.icon ? (
        <Avatar alt={lang.label} src={lang.icon} sx={{ width: 36, height: 36 }} />
      ) : (
        <Typography variant="overline" noWrap>
          {lang.label}
        </Typography>
      )}
    </Stack>
  );
}

SettingLanguageOption.propTypes = {
  lang: PropTypes.object,
  currentLang: PropTypes.object,
  onChangeLang: PropTypes.func
};
