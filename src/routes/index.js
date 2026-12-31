import { Suspense, lazy } from 'react';
import { Navigate, useRoutes, useLocation } from 'react-router-dom';
// layouts
import MainLayout from '../layouts/main';
import DashboardLayout from '../layouts/dashboard';
import LogoOnlyLayout from '../layouts/LogoOnlyLayout';
// guards
import GuestGuard from '../guards/GuestGuard';
import AuthGuard from '../guards/AuthGuard';
// components
import LoadingScreen from '../components/LoadingScreen';
// ----------------------------------------------------------------------

const Loadable = (Component) => (props) => {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { pathname } = useLocation();
  const isDashboard = pathname.includes('/dashboard');

  return (
    <Suspense
      fallback={
        <LoadingScreen
          sx={{
            ...(!isDashboard && {
              top: 0,
              left: 0,
              width: 1,
              zIndex: 9999,
              position: 'fixed'
            })
          }}
        />
      }
    >
      <Component {...props} />
    </Suspense>
  );
};

export default function Router() {
  return useRoutes([
    {
      path: 'auth',
      children: [
        {
          path: 'login',
          element: (
            <GuestGuard>
              <Login />
            </GuestGuard>
          )
        },
        {
          path: 'register',
          element: (
            <GuestGuard>
              <Register />
            </GuestGuard>
          )
        },
        { path: 'reset-password', element: <ResetPassword /> },
        { path: 'get-account-name', element: <GetAccountName /> },
        { path: 'verify', element: <VerifyCode /> }
      ]
    },

    // Dashboard Routes
    {
      path: 'en-US',
      element: (
        <AuthGuard>
          <DashboardLayout />
        </AuthGuard>
      ),
      children: [
        { index: true, element: <Navigate to="/en-US/overview" replace /> },
        { path: 'overview', element: <UserOverview /> },
        { path: 'wallet', element: <Wallet /> },
        { path: 'markets', element: <MarketOverview /> },
        { path: 'portfolio-analytics', element: <PortfolioAnalytics /> },
        { path: 'orders', element: <OrderManagementCenter /> },
        { path: 'transactions', element: <TransactionHistory /> },
        { path: 'deposit', element: <Deposit /> },
        { path: 'withdraw', element: <Withdraw /> },
        { path: 'friendly-transfer', element: <FriendlyTransfer /> },
        { path: 'memberTier', element: <MemberTier /> },
        {
          path: 'app',
          children: [
            { index: true, element: <Navigate to="/en-US/app/security" replace /> },
            { path: 'security', element: <AccountSecurityCenter /> },
            { path: 'update-password', element: <UpdatePassword /> },
            { path: 'update-transaction-key', element: <UpdateTransactionKey /> }
          ]
        },
        {
          path: 'admin',
          children: [
            { index: true, element: <Navigate to="/en-US/admin/overview" replace /> },
            { path: 'overview', element: <AdminOverview /> },
            { path: 'send-message', element: <SendMessage /> },
            { path: 'send-email', element: <SendEmail /> },
            { path: 'users', element: <AdminUserDirectory /> },
            { path: 'financial-operations', element: <AdminFinancialOperations /> },
            { path: 'audit-logs', element: <AdminAuditTrail /> }
          ]
        },
        { path: 'faq', element: <FAQ /> },
        { path: 'notifications', element: <NotificationCenter /> },
        { path: 'progressive-custody', element: <ProgressiveCustody /> },
        { path: 'ai-execution-agent', element: <AgentExecution /> },
        { path: 'strategy-allocations', element: <StrategyAllocations /> },
        { path: 'strategy-management', element: <StrategyManagementCenter /> },
        { path: 'ai-copilot', element: <AITradingCopilot /> },
        { path: 'proof-of-reserves', element: <ZKPProofOfReserves /> },
        { path: 'execution-transparency', element: <ExecutionTransparency /> },
        { path: 'portfolio-margin', element: <PortfolioMargin /> },
        { path: 'margin-health', element: <MarginHealth /> },
        { path: 'multi-sig-custody', element: <MultiSigCustody /> },
        { path: 'kyc-compliance', element: <KycCompliance /> },
        { path: 'institutional-api', element: <InstitutionalApiKeys /> },
        { path: 'compliance-admin', element: <ComplianceAdmin /> },
        { path: 'derivatives-desk', element: <DerivativesDesk /> },
        { path: 'liquidity-router', element: <LiquidityRouter /> },
        { path: 'liquidity-operations', element: <LiquidityOperationsCenter /> },
        { path: 'copy-trading', element: <CopyTrading /> },
        { path: 'referral-affiliate', element: <ReferralAffiliate /> },
        { path: 'otc-desk', element: <OtcDesk /> },
        { path: 'dex-aggregator', element: <DexAggregator /> },
        { path: 'gamification', element: <Gamification /> },
        { path: 'insurance-fund', element: <InsuranceFund /> },
        { path: 'institutional', element: <Institutional /> },
        { path: 'algo-trading', element: <AlgoTrading /> },
        { path: 'Contact-us', element: <ContactUs /> }
      ]
    },

    // Main Routes
    {
      path: '*',
      element: <LogoOnlyLayout />,
      children: [
        { path: '404', element: <NotFound /> },
        { path: '*', element: <Navigate to="/404" replace /> }
      ]
    },
    {
      path: '/',
      element: <MainLayout />,
      children: [{ index: true, element: <LandingPage /> }]
    },
    { path: '*', element: <Navigate to="/404" replace /> }
  ]);
}

// IMPORT COMPONENTS

// Authentication
const Login = Loadable(lazy(() => import('../pages/authentication/Login')));
const Register = Loadable(lazy(() => import('../pages/authentication/Register')));
const ResetPassword = Loadable(lazy(() => import('../pages/authentication/ResetPassword')));
const GetAccountName = Loadable(lazy(() => import('../pages/authentication/GetAccountName')));
const VerifyCode = Loadable(lazy(() => import('../pages/authentication/VerifyCode')));
// Dashboard
const UserOverview = Loadable(lazy(() => import('../pages/UserOverview')));
const Wallet = Loadable(lazy(() => import('../pages/Wallet')));
const MarketOverview = Loadable(lazy(() => import('../pages/MarketOverview')));
const PortfolioAnalytics = Loadable(lazy(() => import('../pages/PortfolioAnalytics')));
const OrderManagementCenter = Loadable(lazy(() => import('../pages/OrderManagementCenter')));
const TransactionHistory = Loadable(lazy(() => import('../pages/TransactionHistory')));
const Deposit = Loadable(lazy(() => import('../pages/Deposit')));
const Withdraw = Loadable(lazy(() => import('../pages/Withdraw')));
const FriendlyTransfer = Loadable(lazy(() => import('../pages/FriendlyTransfer')));
const MemberTier = Loadable(lazy(() => import('../pages/MemberTier')));
const FAQ = Loadable(lazy(() => import('../pages/FAQ')));
const NotificationCenter = Loadable(lazy(() => import('../pages/NotificationCenter')));
const ProgressiveCustody = Loadable(lazy(() => import('../pages/ProgressiveCustody')));
const AgentExecution = Loadable(lazy(() => import('../pages/AgentExecution')));
const StrategyAllocations = Loadable(lazy(() => import('../pages/StrategyAllocations')));
const StrategyManagementCenter = Loadable(lazy(() => import('../pages/StrategyManagementCenter')));
const AITradingCopilot = Loadable(lazy(() => import('../pages/AITradingCopilot')));
const ZKPProofOfReserves = Loadable(lazy(() => import('../pages/ZKPProofOfReserves')));
const ExecutionTransparency = Loadable(lazy(() => import('../pages/ExecutionTransparency')));
const PortfolioMargin = Loadable(lazy(() => import('../pages/PortfolioMargin')));
const MarginHealth = Loadable(lazy(() => import('../pages/MarginHealth')));
const MultiSigCustody = Loadable(lazy(() => import('../pages/MultiSigCustody')));
const KycCompliance = Loadable(lazy(() => import('../pages/KycCompliance')));
const InstitutionalApiKeys = Loadable(lazy(() => import('../pages/InstitutionalApiKeys')));
const ComplianceAdmin = Loadable(lazy(() => import('../pages/ComplianceAdmin')));
const DerivativesDesk = Loadable(lazy(() => import('../pages/DerivativesDesk')));
const LiquidityRouter = Loadable(lazy(() => import('../pages/LiquidityRouter')));
const LiquidityOperationsCenter = Loadable(lazy(() => import('../pages/LiquidityOperationsCenter')));
const CopyTrading = Loadable(lazy(() => import('../pages/CopyTrading')));
const ReferralAffiliate = Loadable(lazy(() => import('../pages/ReferralAffiliate')));
const OtcDesk = Loadable(lazy(() => import('../pages/OtcDesk')));
const DexAggregator = Loadable(lazy(() => import('../pages/DexAggregator')));
const Gamification = Loadable(lazy(() => import('../pages/Gamification')));
const InsuranceFund = Loadable(lazy(() => import('../pages/InsuranceFund')));
const Institutional = Loadable(lazy(() => import('../pages/Institutional')));
const AlgoTrading = Loadable(lazy(() => import('../pages/AlgoTrading')));
const ContactUs = Loadable(lazy(() => import('../pages/ContactUs')));
const AccountSecurityCenter = Loadable(lazy(() => import('../pages/AccountSecurityCenter')));
const UpdatePassword = Loadable(lazy(() => import('../pages/UpdatePassword')));
const UpdateTransactionKey = Loadable(lazy(() => import('../pages/UpdateTransactionKey')));
const NotFound = Loadable(lazy(() => import('../pages/Page404')));
//
const AdminOverview = Loadable(lazy(() => import('../pages/AdminOverview')));
const SendMessage = Loadable(lazy(() => import('../pages/SendMessage')));
const SendEmail = Loadable(lazy(() => import('../pages/SendEmail')));
const AdminUserDirectory = Loadable(lazy(() => import('../pages/AdminUserDirectory')));
const AdminFinancialOperations = Loadable(lazy(() => import('../pages/AdminFinancialOperations')));
const AdminAuditTrail = Loadable(lazy(() => import('../pages/AdminAuditTrail')));
// Main
const LandingPage = Loadable(lazy(() => import('../pages/LandingPage')));
