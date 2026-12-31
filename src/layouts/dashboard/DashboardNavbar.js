import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import PropTypes from 'prop-types';
import { Icon } from '@iconify/react';
import menu2Fill from '@iconify/icons-eva/menu-2-fill';
import { styled } from '@mui/material/styles';
import { Box, Stack, AppBar, Toolbar, IconButton } from '@mui/material';
import useCollapseDrawer from '../../hooks/useCollapseDrawer';
import { MHidden } from '../../components/@material-extend';
import AccountPopover from './AccountPopover';
import { getBalance, getPrices } from '../../redux/actions/dataAction';

const DRAWER_WIDTH = 280;
const COLLAPSE_WIDTH = 102;
const APPBAR_MOBILE = 64;
const APPBAR_DESKTOP = 76;

const RootStyle = styled(AppBar)(({ theme }) => ({
  boxShadow: 'none',
  color: theme.palette.text.primary,
  backgroundColor: theme.palette.background.paper,
  borderBottom: `1px solid ${theme.palette.divider}`,
  [theme.breakpoints.up('lg')]: {
    left: DRAWER_WIDTH,
    width: `calc(100% - ${DRAWER_WIDTH}px)`
  }
}));

const ToolbarStyle = styled(Toolbar)(({ theme }) => ({
  minHeight: APPBAR_MOBILE,
  paddingLeft: theme.spacing(2),
  paddingRight: theme.spacing(2),
  [theme.breakpoints.up('sm')]: {
    paddingLeft: theme.spacing(3),
    paddingRight: theme.spacing(3)
  },
  [theme.breakpoints.up('lg')]: {
    minHeight: APPBAR_DESKTOP,
    paddingLeft: theme.spacing(4),
    paddingRight: theme.spacing(4)
  }
}));

DashboardNavbar.propTypes = {
  onOpenSidebar: PropTypes.func
};

export default function DashboardNavbar({ onOpenSidebar }) {
  const dispatch = useDispatch();
  const { isCollapse } = useCollapseDrawer();

  useEffect(() => {
    dispatch(getBalance());
  }, [dispatch]);

  useEffect(() => {
    dispatch(getPrices());
    const getPricesInterval = setInterval(() => dispatch(getPrices()), 30 * 1000);
    return () => clearInterval(getPricesInterval);
  }, [dispatch]);

  return (
    <RootStyle
      sx={{
        ...(isCollapse && {
          left: { lg: COLLAPSE_WIDTH },
          width: { lg: `calc(100% - ${COLLAPSE_WIDTH}px)` }
        })
      }}
    >
      <ToolbarStyle>
        <MHidden width="lgUp">
          <IconButton
            onClick={onOpenSidebar}
            aria-label="Open navigation menu"
            edge="start"
            sx={{ mr: 1, color: 'text.primary' }}
          >
            <Icon icon={menu2Fill} />
          </IconButton>
        </MHidden>
        <Box sx={{ flexGrow: 1 }} />
        <Stack direction="row" alignItems="center" spacing={{ xs: 0.5, sm: 1.5 }}>
          <AccountPopover />
        </Stack>
      </ToolbarStyle>
    </RootStyle>
  );
}
