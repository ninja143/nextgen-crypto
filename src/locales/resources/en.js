// English is the base resource: every other language overrides only the
// keys it provides, and i18next falls back to these for the rest.
export default {
  appName: 'NextGen Crypto',
  common: {
    search: 'Search',
    loading: 'Loading',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    language: 'Language',
    settings: 'Settings',
    account: 'Account',
    security: 'Security',
    profile: 'Profile',
    notifications: 'Notifications'
  },
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Real-time market overview',
    lastPrice: 'Last price',
    volume: '24h volume',
    balance: 'Available balance',
    buy: 'Buy',
    sell: 'Sell',
    openOrders: 'Open orders',
    markets: 'Markets'
  },
  markets: {
    title: 'Markets',
    live: 'LIVE',
    pair: 'Pair',
    change: 'Change'
  },
  wallet: {
    title: 'Wallet',
    subtitle: 'Live prices and 24h / 7d trends',
    market: 'Market',
    available: 'Available',
    inOrders: 'In open orders',
    totalBalance: 'Total balance'
  },
  trade: {
    title: 'Trade',
    order: 'Place order',
    amount: 'Amount',
    price: 'Price',
    submit: 'Submit order',
    cancelOrder: 'Cancel order'
  },
  settings: {
    title: 'Settings',
    language: 'Language',
    direction: 'Direction',
    mode: 'Mode',
    stretch: 'Stretch'
  }
};
