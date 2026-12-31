import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Container, Stack, Typography } from '@mui/material';
import { Icon } from '@iconify/react';
import Page from '../components/Page';
import useSettings from '../hooks/useSettings';

const securityActions = [
  {
    title: 'Account password',
    description: 'Update the password used to sign in to your account.',
    action: 'Update password',
    path: '/en-US/app/update-password',
    icon: 'solar:lock-password-bold-duotone'
  },
  {
    title: 'Transaction key',
    description: 'Update the key used by the existing transaction verification flow.',
    action: 'Update transaction key',
    path: '/en-US/app/update-transaction-key',
    icon: 'solar:key-bold-duotone'
  }
];

export default function AccountSecurityCenter() {
  const { themeStretch } = useSettings();

  return (
    <Page title="Account Security | NextGen Crypto">
      <Container maxWidth={themeStretch ? false : 'lg'}>
        <Stack spacing={3}>
          <Box>
            <Typography variant="h3" component="h1" gutterBottom>
              Account security
            </Typography>
            <Typography color="text.secondary">
              Manage the sign-in password and transaction key supported by your account.
            </Typography>
          </Box>

          <Alert severity="info">
            This page links to the existing security update flows. It does not display unverified
            device sessions, two-factor status, recovery settings or security audit history.
          </Alert>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
              gap: 2
            }}
          >
            {securityActions.map((item) => (
              <Card key={item.title} sx={{ height: '100%' }}>
                <CardContent sx={{ p: { xs: 2.5, sm: 3 } }}>
                  <Stack spacing={2} alignItems="flex-start">
                    <Box
                      sx={{
                        display: 'grid',
                        placeItems: 'center',
                        width: 48,
                        height: 48,
                        borderRadius: 2,
                        bgcolor: 'action.hover'
                      }}
                    >
                      <Icon icon={item.icon} width={26} height={26} />
                    </Box>
                    <Box>
                      <Typography variant="h6" gutterBottom>
                        {item.title}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {item.description}
                      </Typography>
                    </Box>
                    <Button
                      component={RouterLink}
                      to={item.path}
                      variant="contained"
                      endIcon={<Icon icon="eva:arrow-forward-fill" />}
                    >
                      {item.action}
                    </Button>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Box>
        </Stack>
      </Container>
    </Page>
  );
}
