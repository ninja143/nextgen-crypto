import { Icon } from '@iconify/react';
// routes
import { PATH_DASHBOARD } from '../../routes/paths';
// components
import SvgIconStyle from '../../components/SvgIconStyle';

// ----------------------------------------------------------------------

const getIcon = (name) => (
  <SvgIconStyle src={`/static/icons/navbar/${name}.svg`} sx={{ width: '100%', height: '100%' }} />
);

const ICONS = {
  overview: <Icon icon="carbon:dashboard" style={{ fontSize: '25px' }} />,
  user: <Icon icon="ic:baseline-security" style={{ fontSize: '25px' }} />,
  deposit: getIcon('ic_ecommerce'),
  wallet: <Icon icon="clarity:wallet-solid" style={{ fontSize: '25px' }} />,
  markets: <Icon icon="carbon:chart-line" style={{ fontSize: '25px' }} />,
  portfolioAnalytics: <Icon icon="carbon:chart-combo" style={{ fontSize: '25px' }} />,
  orderManagement: <Icon icon="carbon:order-details" style={{ fontSize: '25px' }} />,
  transactions: <Icon icon="carbon:transaction" style={{ fontSize: '25px' }} />,
  withdraw: <Icon icon="uil:money-withdrawal" style={{ fontSize: '25px' }} />,
  friendlyTransfer: <Icon icon="fa6-solid:money-bill-transfer" style={{ fontSize: '25px' }} />,
  memberTier: <Icon icon="carbon:skill-level-intermediate" style={{ fontSize: '25px' }} />,
  faq: <Icon icon="wpf:faq" style={{ fontSize: '25px' }} />,
  notifications: <Icon icon="carbon:notification" style={{ fontSize: '25px' }} />,
  contactUS: <Icon icon="healthicons:contact-support" style={{ fontSize: '25px' }} />,
  apiKeys: <Icon icon="carbon:api" style={{ fontSize: '25px' }} />,
  compliance: <Icon icon="carbon:security" style={{ fontSize: '25px' }} />,
  complianceAdmin: <Icon icon="carbon:rule" style={{ fontSize: '25px' }} />,
  adminUsers: <Icon icon="carbon:user-multiple" style={{ fontSize: '25px' }} />,
  financialOperations: <Icon icon="carbon:finance" style={{ fontSize: '25px' }} />,
  auditTrail: <Icon icon="carbon:document" style={{ fontSize: '25px' }} />,
  custody: <Icon icon="carbon:wallet" style={{ fontSize: '25px' }} />,
  agent: <Icon icon="carbon:bot" style={{ fontSize: '25px' }} />,
  strategies: <Icon icon="carbon:chart-multitype" style={{ fontSize: '25px' }} />,
  executionTransparency: <Icon icon="carbon:chart-line-data" style={{ fontSize: '25px' }} />,
  marginHealth: <Icon icon="carbon:activity" style={{ fontSize: '25px' }} />,
  proofOfReserves: <Icon icon="carbon:security" style={{ fontSize: '25px' }} />,
  liquidityRouter: <Icon icon="carbon:route" style={{ fontSize: '25px' }} />,
  liquidityOperations: <Icon icon="carbon:network-3" style={{ fontSize: '25px' }} />,
  affiliate: <Icon icon="carbon:share-knowledge" style={{ fontSize: '25px' }} />
};

const sidebarConfig = [
  // GENERAL
  // ----------------------------------------------------------------------
  {
    subheader: 'Payment',
    items: [
      { title: 'Overview', path: PATH_DASHBOARD.general.overview, icon: ICONS.overview },
      { title: 'Markets', path: PATH_DASHBOARD.general.markets, icon: ICONS.markets },
      { title: 'Portfolio Analytics', path: PATH_DASHBOARD.general.portfolioAnalytics, icon: ICONS.portfolioAnalytics },
      { title: 'Orders & Execution', path: PATH_DASHBOARD.general.orderManagement, icon: ICONS.orderManagement },
      { title: 'Wallet', path: PATH_DASHBOARD.general.wallet, icon: ICONS.wallet },
      { title: 'Transaction History', path: PATH_DASHBOARD.general.transactionHistory, icon: ICONS.transactions },
      { title: 'Deposit', path: PATH_DASHBOARD.general.deposit, icon: ICONS.deposit },
      { title: 'Withdraw', path: PATH_DASHBOARD.general.withdraw, icon: ICONS.withdraw },
      { title: 'Friendly Transfer', path: PATH_DASHBOARD.general.friendlyTransfer, icon: ICONS.friendlyTransfer },
      { title: 'Member Tier', path: PATH_DASHBOARD.general.memberTier, icon: ICONS.memberTier },
      { title: 'Referral & Affiliate', path: PATH_DASHBOARD.general.referralAffiliate, icon: ICONS.affiliate }
    ]
  },

  // MANAGEMENT
  // ----------------------------------------------------------------------
  {
    subheader: 'Trading & Verification',
    items: [
      { title: 'Liquidity Router', path: PATH_DASHBOARD.general.liquidityRouter, icon: ICONS.liquidityRouter },
      {
        title: 'Liquidity Operations',
        path: PATH_DASHBOARD.general.liquidityOperations,
        icon: ICONS.liquidityOperations
      },
      {
        title: 'Execution Transparency',
        path: PATH_DASHBOARD.general.executionTransparency,
        icon: ICONS.executionTransparency
      },
      { title: 'Margin Health History', path: PATH_DASHBOARD.general.marginHealth, icon: ICONS.marginHealth },
      { title: 'Proof of Reserves', path: PATH_DASHBOARD.general.proofOfReserves, icon: ICONS.proofOfReserves }
    ]
  },

  {
    subheader: 'Custody & Automation',
    items: [
      { title: 'Progressive Custody', path: PATH_DASHBOARD.general.progressiveCustody, icon: ICONS.custody },
      { title: 'AI Execution Agent', path: PATH_DASHBOARD.general.aiExecutionAgent, icon: ICONS.agent },
      { title: 'Strategy Allocations', path: PATH_DASHBOARD.general.strategyAllocations, icon: ICONS.strategies },
      { title: 'Strategy Management', path: PATH_DASHBOARD.general.strategyManagement, icon: ICONS.strategies }
    ]
  },

  {
    subheader: 'Institutional & Compliance',
    items: [
      { title: 'Institutional API Keys', path: PATH_DASHBOARD.general.institutionalApiKeys, icon: ICONS.apiKeys },
      { title: 'KYC & AML', path: PATH_DASHBOARD.general.kycCompliance, icon: ICONS.compliance },
      { title: 'Compliance Administration', path: PATH_DASHBOARD.general.complianceAdmin, icon: ICONS.complianceAdmin },
      { title: 'User Directory', path: PATH_DASHBOARD.admin.users, icon: ICONS.adminUsers },
      {
        title: 'Financial Operations',
        path: PATH_DASHBOARD.admin.financialOperations,
        icon: ICONS.financialOperations
      },
      { title: 'Admin Audit Trail', path: '/en-US/admin/audit-logs', icon: ICONS.auditTrail }
    ]
  },

  {
    subheader: 'Support',
    items: [
      {
        title: 'Security',
        path: PATH_DASHBOARD.app.securityCenter,
        icon: ICONS.user,
        children: [
          { title: 'Update Password', path: PATH_DASHBOARD.app.updatePassword },
          { title: 'Update Transaction Key', path: PATH_DASHBOARD.app.updateTrxKey }
        ]
      },
      { title: 'FAQs', path: PATH_DASHBOARD.general.faq, icon: ICONS.faq },
      { title: 'Notifications & Devices', path: PATH_DASHBOARD.general.notificationCenter, icon: ICONS.notifications },
      { title: 'Contact Us', path: PATH_DASHBOARD.general.contactUS, icon: ICONS.contactUS }
    ]
  }
];

export default sidebarConfig;
