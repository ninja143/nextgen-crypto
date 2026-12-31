import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { styled, useTheme } from '@mui/material/styles';
import useCollapseDrawer from '../../hooks/useCollapseDrawer';
import DashboardNavbar from './DashboardNavbar';
import DashboardSidebar from './DashboardSidebar';

const APP_BAR_MOBILE = 64;
const APP_BAR_DESKTOP = 76;
const DRAWER_WIDTH = 280;
const COLLAPSE_WIDTH = 102;

const RootStyle = styled('div')({
  display: 'flex',
  minHeight: '100vh',
  width: '100%',
  overflow: 'hidden'
});

const MainStyle = styled('main')(({ theme }) => ({
  flexGrow: 1,
  minWidth: 0,
  minHeight: '100vh',
  overflowX: 'hidden',
  paddingTop: `calc(${APP_BAR_MOBILE}px + ${theme.spacing(3)})`,
  paddingBottom: theme.spacing(6),
  paddingLeft: theme.spacing(2),
  paddingRight: theme.spacing(2),
  [theme.breakpoints.up('sm')]: {
    paddingLeft: theme.spacing(3),
    paddingRight: theme.spacing(3)
  },
  [theme.breakpoints.up('lg')]: {
    paddingTop: `calc(${APP_BAR_DESKTOP}px + ${theme.spacing(3)})`,
    paddingLeft: theme.spacing(4),
    paddingRight: theme.spacing(4)
  }
}));

export default function DashboardLayout() {
  const theme = useTheme();
  const { collapseClick, isCollapse } = useCollapseDrawer();
  const [open, setOpen] = useState(false);
  const drawerWidth = collapseClick ? COLLAPSE_WIDTH : DRAWER_WIDTH;

  return (
    <RootStyle>
      <DashboardNavbar onOpenSidebar={() => setOpen(true)} />
      <DashboardSidebar isOpenSidebar={open} onCloseSidebar={() => setOpen(false)} />
      <MainStyle
        sx={{
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          ml: { lg: collapseClick ? `${COLLAPSE_WIDTH}px` : 0 },
          transition: theme.transitions.create(['margin-left', 'width'], {
            duration: theme.transitions.duration.shorter
          }),
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none'
          }
        }}
      >
        <Outlet />
      </MainStyle>
    </RootStyle>
  );
}
