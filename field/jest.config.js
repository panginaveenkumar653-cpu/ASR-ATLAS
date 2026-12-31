module.exports = {
  preset: 'jest-expo/android',
  setupFiles: ['./src/test/native.ts'],
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  testTimeout: 15000,
}
