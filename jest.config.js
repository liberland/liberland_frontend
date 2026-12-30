module.exports = {
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  transform: {
    '^.+\\.[jt]sx?$': ['babel-jest', {
      presets: [
        ['@babel/preset-env', { targets: { node: 'current' } }],
        ['@babel/preset-react', { runtime: 'automatic' }],
      ],
      plugins: [
        '@babel/plugin-proposal-class-properties',
        '@babel/plugin-proposal-optional-chaining',
        // Needed to transform @polkadot/types-codec, which uses static class
        // blocks, when it is pulled into a test bundle.
        '@babel/plugin-proposal-class-static-block',
      ],
    }],
  },
  moduleNameMapper: {
    // Node cannot load antd's ES modules directly; `lib` holds the same components as CommonJS.
    '^antd/es/(.*)$': 'antd/lib/$1',
    '\\.(scss|sass|css)$': 'identity-obj-proxy',
    '\\.svg$': '<rootDir>/src/__mocks__/fileMock.js',
    '\\.(png|jpg|gif|ico)$': '<rootDir>/src/__mocks__/fileMock.js',
  },
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)', '**/*.test.[jt]s?(x)'],
  collectCoverageFrom: [
    'src/components/Feed/**/*.js',
    'src/components/Layout/Sider/**/*.js',
    'src/components/Layout/DesktopHeader/**/*.js',
    'src/components/Layout/index.js',
  ],
  transformIgnorePatterns: [
    '/node_modules/(?!(@polkadot|usehooks-ts)/)',
  ],
};
