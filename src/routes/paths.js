// ----------------------------------------------------------------------

function path(root, sublink) {
  return `${root}${sublink}`;
}

const ROOTS_AUTH = '/auth';
const ROOTS_DASHBOARD = '/en-US';

// ----------------------------------------------------------------------

export const PATH_AUTH = {
  root: ROOTS_AUTH,
  login: path(ROOTS_AUTH, '/login'),
  loginUnprotected: path(ROOTS_AUTH, '/login-unprotected'),
  register: path(ROOTS_AUTH, '/register'),
  registerUnprotected: path(ROOTS_AUTH, '/register-unprotected'),
  resetPassword: path(ROOTS_AUTH, '/reset-password'),
  getAccountName: path(ROOTS_AUTH, '/get-account-name'),
  verify: path(ROOTS_AUTH, '/verify')
};

// ----------------------------------------------------------------------

export const PATH_DASHBOARD = {
  root: ROOTS_DASHBOARD,
  general: {
    overview: path(ROOTS_DASHBOARD, '/overview'),
    wallet: path(ROOTS_DASHBOARD, '/wallet'),
    markets: path(ROOTS_DASHBOARD, '/markets'),
    portfolioAnalytics: path(ROOTS_DASHBOARD, '/portfolio-analytics'),
    orderManagement: path(ROOTS_DASHBOARD, '/orders'),
    transactionHistory: path(ROOTS_DASHBOARD, '/transactions'),
    deposit: path(ROOTS_DASHBOARD, '/deposit'),
    withdraw: path(ROOTS_DASHBOARD, '/withdraw'),
    friendlyTransfer: path(ROOTS_DASHBOARD, '/friendly-transfer'),
    memberTier: path(ROOTS_DASHBOARD, '/memberTier'),
    faq: path(ROOTS_DASHBOARD, '/faq'),
    notificationCenter: path(ROOTS_DASHBOARD, '/notifications'),
    aiCopilot: path(ROOTS_DASHBOARD, '/ai-copilot'),
    proofOfReserves: path(ROOTS_DASHBOARD, '/proof-of-reserves'),
    executionTransparency: path(ROOTS_DASHBOARD, '/execution-transparency'),
    portfolioMargin: path(ROOTS_DASHBOARD, '/portfolio-margin'),
    marginHealth: path(ROOTS_DASHBOARD, '/margin-health'),
    multiSigCustody: path(ROOTS_DASHBOARD, '/multi-sig-custody'),
    kycCompliance: path(ROOTS_DASHBOARD, '/kyc-compliance'),
    institutionalApiKeys: path(ROOTS_DASHBOARD, '/institutional-api'),
    complianceAdmin: path(ROOTS_DASHBOARD, '/compliance-admin'),
    derivativesDesk: path(ROOTS_DASHBOARD, '/derivatives-desk'),
    liquidityRouter: path(ROOTS_DASHBOARD, '/liquidity-router'),
    liquidityOperations: path(ROOTS_DASHBOARD, '/liquidity-operations'),
    copyTrading: path(ROOTS_DASHBOARD, '/copy-trading'),
    referralAffiliate: path(ROOTS_DASHBOARD, '/referral-affiliate'),
    otcDesk: path(ROOTS_DASHBOARD, '/otc-desk'),
    dexAggregator: path(ROOTS_DASHBOARD, '/dex-aggregator'),
    gamification: path(ROOTS_DASHBOARD, '/gamification'),
    insuranceFund: path(ROOTS_DASHBOARD, '/insurance-fund'),
    institutional: path(ROOTS_DASHBOARD, '/institutional'),
    algoTrading: path(ROOTS_DASHBOARD, '/algo-trading'),
    progressiveCustody: path(ROOTS_DASHBOARD, '/progressive-custody'),
    aiExecutionAgent: path(ROOTS_DASHBOARD, '/ai-execution-agent'),
    strategyAllocations: path(ROOTS_DASHBOARD, '/strategy-allocations'),
    strategyManagement: path(ROOTS_DASHBOARD, '/strategy-management'),
    contactUS: path(ROOTS_DASHBOARD, '/contact-us')
  },
  app: {
    root: path(ROOTS_DASHBOARD, '/app'),
    securityCenter: path(ROOTS_DASHBOARD, '/app/security'),
    updatePassword: path(ROOTS_DASHBOARD, '/app/update-password'),
    updateTrxKey: path(ROOTS_DASHBOARD, '/app/update-transaction-key')
  },
  admin: {
    overview: path(ROOTS_DASHBOARD, '/admin/overview'),
    sendMessage: path(ROOTS_DASHBOARD, '/admin/send-message'),
    sendEmail: path(ROOTS_DASHBOARD, '/admin/send-email'),
    users: path(ROOTS_DASHBOARD, '/admin/users'),
    financialOperations: path(ROOTS_DASHBOARD, '/admin/financial-operations')
  }
};
