module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    env: {
      // Production builds drop console.log/info/debug so request and response
      // bodies (traveller names, passport details, booking payloads) never reach
      // the device log. warn/error are kept for crash diagnostics.
      production: {
        plugins: [['transform-remove-console', { exclude: ['error', 'warn'] }]],
      },
    },
  };
};
