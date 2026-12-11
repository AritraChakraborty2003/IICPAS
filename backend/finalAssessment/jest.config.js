/** Jest config for the Final Assessment unit tests (no database needed). */
module.exports = {
  testEnvironment: 'node',
  rootDir: __dirname,
  roots: ['<rootDir>/tests'],
  testTimeout: 15000,
};
