// Extends app.json. The Firebase config (google-services.json) is not in git:
// Expo cloud builds get it from the GOOGLE_SERVICES_JSON file variable on EAS,
// and local builds read a git-ignored copy next to this file.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
})
