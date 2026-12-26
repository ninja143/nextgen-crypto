const webpack = require('webpack');

module.exports = function override(config) {
  config.resolve.fallback = {
    ...config.resolve.fallback,
    crypto: require.resolve('crypto-browserify'),
    stream: require.resolve('stream-browserify'),
    util: require.resolve('util/'),
    buffer: require.resolve('buffer/'),
    process: require.resolve('process/browser.js'),
    vm: require.resolve('vm-browserify')
  };

  config.resolve.alias = {
    ...config.resolve.alias,
    'process/browser': require.resolve('process/browser.js')
  };

  config.plugins.push(
    new webpack.ProvidePlugin({
      process: 'process/browser.js',
      Buffer: ['buffer', 'Buffer']
    })
  );

  // "type": "module" in package.json makes webpack treat .js files as strict ESM,
  // which rejects extensionless relative imports. Force auto module type.
  config.module.rules.push({
    test: /\.(js|jsx|mjs|cjs)$/,
    type: 'javascript/auto',
    resolve: { fullySpecified: false }
  });

  return config;
};
